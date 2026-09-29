"""
Async AI job lifecycle.

Sourcing takes far longer than the backend's 15-second HTTP timeout, so it
cannot be a synchronous call. The backend already models this — it creates an
``AiJob`` and dispatches — but **there is currently no path for a result to come
back**: nothing in the backend ever moves a job out of ``QUEUED``.

This module implements the AI side of that missing loop:

    Backend                          AI Service
    -------                          ----------
    POST /v1/sourcing-jobs   ---->   accept, return 202 + jobId
                                     status: RUNNING
                                     ... orchestration runs ...
                                     status: SUCCEEDED / FAILED
    POST {callback}          <----   deliver result
    persist + notify UI

The status vocabulary mirrors the backend's ``AiJobStatus``
(``QUEUED | RUNNING | SUCCEEDED | FAILED | CANCELLED``) exactly, and the payload
fills the fields its ``AiJob`` entity already declares — ``output``, ``error``,
``startedAt``, ``finishedAt``, ``latencyMs``, ``attempts``, ``correlationId``.
No new vocabulary is invented.

Idempotency
-----------
Callbacks are retried, so they must be safe to deliver twice. Every callback
carries a stable ``idempotencyKey`` derived from the job id and terminal status.
Redelivery of the same key must be a no-op on the backend — the contract is
documented in ``docs/BACKEND_HANDOFF.md``.

Storage
-------
Job state lives in an in-memory store, deliberately. The AI service must not own
persistence (§4); the backend's ``AiJob`` is the durable record. This store only
tracks work in flight in this process, and ``JobStore`` is an interface the
database team can replace if durable AI-side state is ever wanted.
"""

from __future__ import annotations

import asyncio
import hashlib
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from shared.logger import get_logger

logger = get_logger(__name__)


def _utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


# Mirrors RAP_Backend .../ai-jobs/ai-job.entities.ts AiJobStatus.
JOB_QUEUED = "QUEUED"
JOB_RUNNING = "RUNNING"
JOB_SUCCEEDED = "SUCCEEDED"
JOB_FAILED = "FAILED"
JOB_CANCELLED = "CANCELLED"

TERMINAL_STATUSES = frozenset({JOB_SUCCEEDED, JOB_FAILED, JOB_CANCELLED})

# Mirrors the backend's AiAgent union.
AGENT_SOURCING = "SOURCING"


class WireModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=True, extra="forbid"
    )


class AiJob(WireModel):
    """
    AI-side view of a job, shaped to the backend's ``AiJob`` entity.

    Only the fields the AI service can actually populate are present; the
    backend owns the rest of its own record.
    """

    id: str
    agent: str = AGENT_SOURCING
    status: str = JOB_QUEUED

    entity_type: Optional[str] = None
    entity_id: Optional[str] = None

    attempts: int = 0
    max_attempts: int = 3

    output: Optional[Dict[str, Any]] = None
    error: Optional[str] = None

    queued_at: str = Field(default_factory=_utc_now)
    started_at: Optional[str] = None
    finished_at: Optional[str] = None
    latency_ms: Optional[int] = None

    correlation_id: Optional[str] = None
    callback_url: Optional[str] = None

    @property
    def is_terminal(self) -> bool:
        return self.status in TERMINAL_STATUSES

    def idempotency_key(self) -> str:
        """
        Stable key for the terminal callback.

        Derived from job id + status, so a retried delivery of the same outcome
        carries the same key and the backend can discard the duplicate. A job
        that legitimately transitions to a *different* terminal status would
        produce a different key.
        """
        basis = f"{self.id}:{self.status}"
        return hashlib.sha256(basis.encode("utf-8")).hexdigest()[:32]


class JobCallbackPayload(WireModel):
    """The body POSTed to the backend's callback URL when a job finishes."""

    job_id: str
    status: str
    agent: str = AGENT_SOURCING

    entity_type: Optional[str] = None
    entity_id: Optional[str] = None

    output: Optional[Dict[str, Any]] = None
    error: Optional[str] = None

    started_at: Optional[str] = None
    finished_at: Optional[str] = None
    latency_ms: Optional[int] = None
    attempts: int = 0

    correlation_id: Optional[str] = None
    idempotency_key: str


class JobStore:
    """
    In-process job registry.

    Not durable, and deliberately so — the backend's ``AiJob`` is the system of
    record. Replaceable by the database team if AI-side durability is ever
    needed; the orchestrator only uses the four methods below.
    """

    def __init__(self) -> None:
        self._jobs: Dict[str, AiJob] = {}
        self._lock = asyncio.Lock()

    async def create(self, job: AiJob) -> AiJob:
        async with self._lock:
            self._jobs[job.id] = job
        return job

    async def get(self, job_id: str) -> Optional[AiJob]:
        async with self._lock:
            job = self._jobs.get(job_id)
            return job.model_copy(deep=True) if job else None

    async def update(self, job_id: str, **patch: Any) -> Optional[AiJob]:
        async with self._lock:
            job = self._jobs.get(job_id)
            if job is None:
                return None
            for key, value in patch.items():
                setattr(job, key, value)
            return job.model_copy(deep=True)

    async def list(self) -> List[AiJob]:
        async with self._lock:
            return [job.model_copy(deep=True) for job in self._jobs.values()]


class JobRunner:
    """
    Runs a job in the background and delivers the result to the backend.

    Transitions ``QUEUED -> RUNNING -> SUCCEEDED|FAILED``, timing the run and
    reporting either outcome. A failure is delivered just as reliably as a
    success: a job that silently stops reporting leaves the recruiter's UI
    spinning forever, which is worse than a visible error.
    """

    def __init__(
        self,
        store: JobStore,
        callback_client: Optional[Any] = None,
    ) -> None:
        self.store = store
        self._callback_client = callback_client
        self._tasks: Dict[str, asyncio.Task] = {}

    async def submit(self, job: AiJob, coro_factory) -> AiJob:
        """
        Register a job and start it in the background.

        ``coro_factory`` is a zero-arg callable returning a coroutine that
        resolves to the job's ``output`` dict.
        """
        await self.store.create(job)
        task = asyncio.ensure_future(self._execute(job.id, coro_factory))
        self._tasks[job.id] = task
        return job

    async def _execute(self, job_id: str, coro_factory) -> None:
        started_at = _utc_now()
        started_perf = time.perf_counter()

        job = await self.store.update(
            job_id, status=JOB_RUNNING, started_at=started_at, attempts=1
        )
        if job is None:  # pragma: no cover - defensive
            return

        try:
            output = await coro_factory()
            job = await self.store.update(
                job_id,
                status=JOB_SUCCEEDED,
                output=output,
                finished_at=_utc_now(),
                latency_ms=int((time.perf_counter() - started_perf) * 1000),
            )
            logger.info(
                "job succeeded",
                extra={"job_id": job_id, "latency_ms": job.latency_ms if job else None},
            )

        except Exception as exc:  # noqa: BLE001
            job = await self.store.update(
                job_id,
                status=JOB_FAILED,
                # Type only: an exception message can carry a credential or PII.
                error=f"{type(exc).__name__}: job execution failed.",
                finished_at=_utc_now(),
                latency_ms=int((time.perf_counter() - started_perf) * 1000),
            )
            logger.warning(
                "job failed",
                extra={"job_id": job_id, "error_type": type(exc).__name__},
            )

        if job is not None:
            await self._deliver(job)

    async def _deliver(self, job: AiJob) -> None:
        """Deliver the terminal result to the backend, if a callback was given."""
        if not job.callback_url or self._callback_client is None:
            logger.info(
                "no callback configured; result retrievable by polling",
                extra={"job_id": job.id, "status": job.status},
            )
            return

        payload = JobCallbackPayload(
            job_id=job.id,
            status=job.status,
            agent=job.agent,
            entity_type=job.entity_type,
            entity_id=job.entity_id,
            output=job.output,
            error=job.error,
            started_at=job.started_at,
            finished_at=job.finished_at,
            latency_ms=job.latency_ms,
            attempts=job.attempts,
            correlation_id=job.correlation_id,
            idempotency_key=job.idempotency_key(),
        )

        try:
            await self._callback_client.deliver(job.callback_url, payload)
        except Exception as exc:  # noqa: BLE001
            # The job itself succeeded; only delivery failed. The backend can
            # still poll for status, so this is a warning, not a job failure.
            logger.warning(
                "callback delivery failed; result remains retrievable by polling",
                extra={"job_id": job.id, "error_type": type(exc).__name__},
            )

    async def wait(self, job_id: str, timeout: Optional[float] = None) -> None:
        """Await a job's completion. Used by tests and shutdown."""
        task = self._tasks.get(job_id)
        if task is not None:
            await asyncio.wait_for(asyncio.shield(task), timeout=timeout)
