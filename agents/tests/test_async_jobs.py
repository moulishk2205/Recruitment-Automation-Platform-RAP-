"""
Async job lifecycle and callback delivery.

Covers the full state machine (QUEUED -> RUNNING -> SUCCEEDED/FAILED), callback
delivery, retry behaviour, and idempotency — the loop the backend currently has
no path for.
"""

from __future__ import annotations

import asyncio
from typing import List

import httpx
import pytest

from core.callback_client import BackendCallbackClient, CallbackDeliveryError
from core.jobs import (
    JOB_FAILED,
    JOB_QUEUED,
    JOB_RUNNING,
    JOB_SUCCEEDED,
    AiJob,
    JobCallbackPayload,
    JobRunner,
    JobStore,
)


class RecordingCallbackClient:
    """Captures deliveries instead of making network calls."""

    def __init__(self, fail: bool = False) -> None:
        self.deliveries: List[JobCallbackPayload] = []
        self.fail = fail

    async def deliver(self, url: str, payload: JobCallbackPayload) -> None:
        if self.fail:
            raise CallbackDeliveryError("simulated delivery failure")
        self.deliveries.append(payload)


@pytest.fixture()
def store() -> JobStore:
    return JobStore()


class TestJobLifecycle:
    @pytest.mark.asyncio
    async def test_job_starts_queued(self, store):
        job = AiJob(id="j1")
        assert job.status == JOB_QUEUED
        assert job.is_terminal is False

    @pytest.mark.asyncio
    async def test_successful_job_reaches_succeeded(self, store):
        runner = JobRunner(store=store)

        async def work():
            return {"candidates": 3}

        await runner.submit(AiJob(id="j1"), work)
        await runner.wait("j1", timeout=5)

        job = await store.get("j1")
        assert job.status == JOB_SUCCEEDED
        assert job.output == {"candidates": 3}
        assert job.started_at and job.finished_at
        assert job.latency_ms is not None
        assert job.attempts == 1

    @pytest.mark.asyncio
    async def test_failing_job_reaches_failed_not_stuck(self, store):
        """
        A job that dies must report FAILED.

        Silently stopping would leave the recruiter's UI spinning forever, which
        is worse than a visible error.
        """
        runner = JobRunner(store=store)

        async def work():
            raise RuntimeError("provider exploded")

        await runner.submit(AiJob(id="j2"), work)
        await runner.wait("j2", timeout=5)

        job = await store.get("j2")
        assert job.status == JOB_FAILED
        assert job.is_terminal is True
        assert job.error and "RuntimeError" in job.error

    @pytest.mark.asyncio
    async def test_error_message_does_not_leak_internals(self, store):
        runner = JobRunner(store=store)

        async def work():
            raise RuntimeError("connection string postgres://user:pw@host/db")

        await runner.submit(AiJob(id="j3"), work)
        await runner.wait("j3", timeout=5)

        job = await store.get("j3")
        assert "postgres://" not in job.error
        assert "pw@host" not in job.error

    @pytest.mark.asyncio
    async def test_job_passes_through_running(self, store):
        runner = JobRunner(store=store)
        observed = []

        async def work():
            observed.append((await store.get("j4")).status)
            return {}

        await runner.submit(AiJob(id="j4"), work)
        await runner.wait("j4", timeout=5)

        assert observed == [JOB_RUNNING]


class TestCallbackDelivery:
    @pytest.mark.asyncio
    async def test_success_is_delivered(self, store):
        client = RecordingCallbackClient()
        runner = JobRunner(store=store, callback_client=client)

        async def work():
            return {"ranked": []}

        await runner.submit(
            AiJob(id="j1", callback_url="https://backend/callback"), work
        )
        await runner.wait("j1", timeout=5)

        assert len(client.deliveries) == 1
        assert client.deliveries[0].status == JOB_SUCCEEDED

    @pytest.mark.asyncio
    async def test_failure_is_also_delivered(self, store):
        """Failures must reach the backend as reliably as successes."""
        client = RecordingCallbackClient()
        runner = JobRunner(store=store, callback_client=client)

        async def work():
            raise ValueError("nope")

        await runner.submit(
            AiJob(id="j2", callback_url="https://backend/callback"), work
        )
        await runner.wait("j2", timeout=5)

        assert client.deliveries[0].status == JOB_FAILED
        assert client.deliveries[0].error

    @pytest.mark.asyncio
    async def test_delivery_failure_does_not_fail_the_job(self, store):
        """
        The work succeeded; only delivery failed. The result must remain
        retrievable by polling rather than being marked failed.
        """
        runner = JobRunner(store=store, callback_client=RecordingCallbackClient(fail=True))

        async def work():
            return {"ok": True}

        await runner.submit(
            AiJob(id="j3", callback_url="https://backend/callback"), work
        )
        await runner.wait("j3", timeout=5)

        job = await store.get("j3")
        assert job.status == JOB_SUCCEEDED
        assert job.output == {"ok": True}

    @pytest.mark.asyncio
    async def test_no_callback_url_is_fine(self, store):
        client = RecordingCallbackClient()
        runner = JobRunner(store=store, callback_client=client)

        async def work():
            return {}

        await runner.submit(AiJob(id="j4"), work)
        await runner.wait("j4", timeout=5)

        assert client.deliveries == []
        assert (await store.get("j4")).status == JOB_SUCCEEDED


class TestIdempotency:
    def test_key_is_stable_for_the_same_outcome(self):
        a = AiJob(id="j1", status=JOB_SUCCEEDED)
        b = AiJob(id="j1", status=JOB_SUCCEEDED)
        assert a.idempotency_key() == b.idempotency_key()

    def test_key_differs_between_jobs(self):
        a = AiJob(id="j1", status=JOB_SUCCEEDED)
        b = AiJob(id="j2", status=JOB_SUCCEEDED)
        assert a.idempotency_key() != b.idempotency_key()

    def test_key_differs_between_outcomes(self):
        a = AiJob(id="j1", status=JOB_SUCCEEDED)
        b = AiJob(id="j1", status=JOB_FAILED)
        assert a.idempotency_key() != b.idempotency_key()

    @pytest.mark.asyncio
    async def test_duplicate_delivery_carries_the_same_key(self, store):
        """A retried delivery must be discardable by the backend."""
        client = RecordingCallbackClient()
        runner = JobRunner(store=store, callback_client=client)

        async def work():
            return {}

        await runner.submit(
            AiJob(id="j1", callback_url="https://backend/cb"), work
        )
        await runner.wait("j1", timeout=5)

        job = await store.get("j1")
        payload = client.deliveries[0]
        assert payload.idempotency_key == job.idempotency_key()


class TestCallbackClientRetries:
    @pytest.mark.asyncio
    async def test_retries_5xx_then_succeeds(self, monkeypatch):
        monkeypatch.setattr(asyncio, "sleep", _no_sleep)
        attempts = {"n": 0}

        def handler(request: httpx.Request) -> httpx.Response:
            attempts["n"] += 1
            if attempts["n"] < 3:
                return httpx.Response(503)
            return httpx.Response(200, json={"ok": True})

        transport = httpx.MockTransport(handler)
        async with httpx.AsyncClient(transport=transport) as http:
            client = BackendCallbackClient(client=http, max_retries=3)
            await client.deliver("https://backend/cb", _payload())

        assert attempts["n"] == 3

    @pytest.mark.asyncio
    async def test_does_not_retry_4xx(self, monkeypatch):
        """A rejected payload will be rejected identically on resend."""
        monkeypatch.setattr(asyncio, "sleep", _no_sleep)
        attempts = {"n": 0}

        def handler(request: httpx.Request) -> httpx.Response:
            attempts["n"] += 1
            return httpx.Response(422, json={"error": "bad payload"})

        transport = httpx.MockTransport(handler)
        async with httpx.AsyncClient(transport=transport) as http:
            client = BackendCallbackClient(client=http, max_retries=3)
            with pytest.raises(CallbackDeliveryError):
                await client.deliver("https://backend/cb", _payload())

        assert attempts["n"] == 1

    @pytest.mark.asyncio
    async def test_409_is_treated_as_success(self, monkeypatch):
        """409 means the backend already recorded it — idempotency working."""
        monkeypatch.setattr(asyncio, "sleep", _no_sleep)

        transport = httpx.MockTransport(lambda r: httpx.Response(409))
        async with httpx.AsyncClient(transport=transport) as http:
            client = BackendCallbackClient(client=http)
            await client.deliver("https://backend/cb", _payload())  # no raise

    @pytest.mark.asyncio
    async def test_sends_auth_and_idempotency_headers(self, monkeypatch):
        monkeypatch.setattr(asyncio, "sleep", _no_sleep)
        captured = {}

        def handler(request: httpx.Request) -> httpx.Response:
            captured.update(dict(request.headers))
            return httpx.Response(200)

        transport = httpx.MockTransport(handler)
        async with httpx.AsyncClient(transport=transport) as http:
            client = BackendCallbackClient(client=http, api_key="secret-key")
            await client.deliver("https://backend/cb", _payload())

        assert captured["authorization"] == "Bearer secret-key"
        assert captured["idempotency-key"] == "key-abc"
        assert captured["x-request-id"] == "corr-1"

    @pytest.mark.asyncio
    async def test_raises_after_exhausting_retries(self, monkeypatch):
        monkeypatch.setattr(asyncio, "sleep", _no_sleep)

        transport = httpx.MockTransport(lambda r: httpx.Response(500))
        async with httpx.AsyncClient(transport=transport) as http:
            client = BackendCallbackClient(client=http, max_retries=2)
            with pytest.raises(CallbackDeliveryError):
                await client.deliver("https://backend/cb", _payload())


async def _no_sleep(*_args, **_kwargs):
    return None


def _payload() -> JobCallbackPayload:
    return JobCallbackPayload(
        job_id="j1",
        status=JOB_SUCCEEDED,
        idempotency_key="key-abc",
        correlation_id="corr-1",
    )
