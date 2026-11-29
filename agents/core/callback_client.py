"""
Callback delivery to the RAP backend.

Mirrors the resilience the backend's own ``HttpClient`` applies to its outbound
calls (`packages/integrations/src/http/http-client.ts`): per-attempt timeout,
bounded retries with exponential backoff, retry only on transient failures, and
correlation-id propagation via ``x-request-id``.

Retry policy
------------
Retried: timeouts, network errors, and 5xx — the backend was unreachable or
briefly broken, so the same request may well succeed.

Not retried: 4xx. A 400 or 422 means the backend rejected the *payload*;
resending it unchanged will fail identically and only adds load. A 409 means the
callback was already recorded, which is the idempotency layer doing its job and
is treated as success.
"""

from __future__ import annotations

import asyncio
from typing import Optional

import httpx

from core.jobs import JobCallbackPayload
from shared.context import get_correlation_id
from shared.logger import get_logger

logger = get_logger(__name__)

DEFAULT_TIMEOUT_SECONDS = 15.0
DEFAULT_MAX_RETRIES = 3


class CallbackDeliveryError(Exception):
    """Raised when a callback could not be delivered after every attempt."""


class BackendCallbackClient:
    """Delivers job results to the backend's callback endpoint."""

    def __init__(
        self,
        api_key: Optional[str] = None,
        timeout_seconds: float = DEFAULT_TIMEOUT_SECONDS,
        max_retries: int = DEFAULT_MAX_RETRIES,
        client: Optional[httpx.AsyncClient] = None,
    ) -> None:
        self.api_key = api_key
        self.timeout_seconds = timeout_seconds
        self.max_retries = max_retries
        self._client = client  # injected in tests; no network

    async def deliver(self, url: str, payload: JobCallbackPayload) -> None:
        """
        POST the payload to ``url``, retrying transient failures.

        Raises
        ------
        CallbackDeliveryError
            Every attempt failed, or the backend rejected the payload
            permanently.
        """
        headers = {
            "content-type": "application/json",
            "accept": "application/json",
            # Lets the backend discard a duplicate delivery cheaply, without
            # having to parse the body first.
            "idempotency-key": payload.idempotency_key,
        }

        correlation_id = payload.correlation_id or get_correlation_id()
        if correlation_id:
            headers["x-request-id"] = correlation_id

        if self.api_key:
            headers["authorization"] = f"Bearer {self.api_key}"

        body = payload.model_dump(by_alias=True, exclude_none=True)

        owns_client = self._client is None
        client = self._client or httpx.AsyncClient(timeout=self.timeout_seconds)

        try:
            last_error: Optional[str] = None

            for attempt in range(1, self.max_retries + 1):
                try:
                    response = await client.post(url, json=body, headers=headers)

                    if 200 <= response.status_code < 300:
                        logger.info(
                            "callback delivered",
                            extra={
                                "job_id": payload.job_id,
                                "status": payload.status,
                                "attempt": attempt,
                            },
                        )
                        return

                    if response.status_code == 409:
                        # Already recorded — idempotency working as intended.
                        logger.info(
                            "callback already recorded by backend (409)",
                            extra={"job_id": payload.job_id},
                        )
                        return

                    if 400 <= response.status_code < 500:
                        # Permanent: the payload is the problem. Retrying an
                        # unchanged body cannot help.
                        raise CallbackDeliveryError(
                            f"Backend rejected callback with "
                            f"{response.status_code} (not retryable)."
                        )

                    last_error = f"Backend responded {response.status_code}."

                except (httpx.TimeoutException, httpx.NetworkError) as exc:
                    last_error = f"{type(exc).__name__} contacting backend."

                if attempt < self.max_retries:
                    await asyncio.sleep(min(2 ** (attempt - 1), 4))

            raise CallbackDeliveryError(
                f"Callback delivery failed after {self.max_retries} attempts: "
                f"{last_error}"
            )

        finally:
            if owns_client:
                await client.aclose()
