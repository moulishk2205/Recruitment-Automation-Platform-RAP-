"""
Shared LLM service.

A single, reusable interface to Gemini with the resilience the RAP engineering
charter (§27) requires: bounded retries with exponential backoff, an explicit
timeout, and hard validation of the response. On exhaustion it raises
``LLMError`` — it never fabricates a result.

Design notes
------------
* **Lazy client construction.** The client is built on first ``generate()``,
  not in ``__init__``. Constructing a service (or importing a module that
  constructs one) therefore does not require a credential, which is what allows
  the test suite and the ``/health`` endpoint to work without a live key.

* **Injectable.** ``LLMService`` accepts an optional ``client``. Tests pass a
  fake implementing ``generate_content``; no network, no key, no monkeypatching
  of module globals.
"""

from __future__ import annotations

import time
from typing import Any, Optional

from shared.config import Settings
from shared.exceptions import LLMError
from shared.logger import get_logger


logger = get_logger(__name__)


class LLMService:
    """Reusable Gemini client wrapper with retries and validation."""

    def __init__(self, client: Optional[Any] = None) -> None:
        # Injected client (tests/fakes) or None -> built lazily on first use.
        self._client = client

    # ------------------------------------------------------------------
    # Client
    # ------------------------------------------------------------------

    @property
    def client(self) -> Any:
        """The Gemini client, constructed on first access."""
        if self._client is None:
            from shared.llm import get_client  # imported late: needs a key

            self._client = get_client()
        return self._client

    @property
    def configured(self) -> bool:
        """True when this service can actually reach an LLM."""
        return self._client is not None or Settings.llm_configured()

    # ------------------------------------------------------------------
    # Generation
    # ------------------------------------------------------------------

    def generate(
        self,
        prompt: str,
        *,
        operation: str = "generate",
        timeout_seconds: Optional[int] = None,
        max_retries: Optional[int] = None,
    ) -> str:
        """
        Generate a completion from Gemini.

        Parameters
        ----------
        prompt:
            The fully-rendered prompt.
        operation:
            Short label used in logs for traceability.
        timeout_seconds:
            Per-attempt timeout. Interactive endpoints pass a value that keeps
            the whole response inside the backend's HTTP timeout.
        max_retries:
            Attempt budget. Interactive endpoints pass 1: retrying a slow call
            only guarantees the caller has already given up.

        Returns
        -------
        str
            The raw, non-empty response text.

        Raises
        ------
        LLMError
            If every attempt fails, or every response is empty. The caller must
            surface this — fabricating a result is never acceptable.
        """
        from google.genai import types  # late import: keeps module import cheap

        attempts = max(1, max_retries if max_retries is not None else Settings.LLM_MAX_RETRIES)
        per_attempt_timeout = max(
            _MIN_DEADLINE_SECONDS,
            timeout_seconds
            if timeout_seconds is not None
            else Settings.LLM_TIMEOUT_SECONDS,
        )
        models = _model_chain()
        model_index = 0
        budget = attempts
        attempt = 0
        last_error: Optional[Exception] = None

        while attempt < budget:
            attempt += 1
            model = models[model_index]
            try:
                logger.info(
                    "LLM request",
                    extra={
                        "operation": operation,
                        "attempt": attempt,
                        "max_retries": budget,
                        "model": model,
                    },
                )

                start = time.perf_counter()

                response = self.client.models.generate_content(
                    model=model,
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        temperature=Settings.TEMPERATURE,
                        max_output_tokens=Settings.MAX_OUTPUT_TOKENS,
                        http_options=types.HttpOptions(
                            timeout=per_attempt_timeout * 1000
                        ),
                    ),
                )

                elapsed = time.perf_counter() - start

                text = getattr(response, "text", None)
                if text is None or not text.strip():
                    raise LLMError("Empty response received from Gemini.")

                logger.info(
                    "LLM completed",
                    extra={
                        "operation": operation,
                        "duration_seconds": round(elapsed, 3),
                        "response_chars": len(text),
                    },
                )
                return text

            except Exception as exc:  # noqa: BLE001 - retried and re-raised below
                last_error = exc
                # Never log the prompt: it can contain candidate PII.
                capacity = _is_capacity_error(exc)
                logger.warning(
                    "LLM attempt failed",
                    extra={
                        "operation": operation,
                        "attempt": attempt,
                        "model": model,
                        "error_type": type(exc).__name__,
                        "status_code": getattr(exc, "code", None),
                    },
                )

                # The model itself is unavailable: retrying it only waits out
                # the caller. Move to the next model immediately, and always
                # give it at least one attempt even if the budget is spent.
                if capacity and model_index + 1 < len(models):
                    model_index += 1
                    budget = max(budget, attempt + 1)
                    logger.info(
                        "LLM falling back to next model",
                        extra={"operation": operation, "model": models[model_index]},
                    )
                    continue

                if attempt >= budget:
                    break

                # Exponential backoff, capped, matching the backend's policy.
                time.sleep(min(2 ** (attempt - 1), 4))

        raise LLMError(
            f"LLM request failed after {attempt} attempts "
            f"(operation={operation}): {type(last_error).__name__}"
        ) from last_error


#: Gemini rejects a shorter per-request deadline with 400 INVALID_ARGUMENT
#: ("Minimum allowed deadline is 10s"), so shorter interactive budgets are
#: raised to it rather than failing every call.
_MIN_DEADLINE_SECONDS = 10

#: Client statuses meaning "this model cannot serve you right now" (retired,
#: out of quota). Every 5xx, and any timeout, is treated the same way: an
#: overloaded model often answers 504 after hanging rather than 503 at once.
_CAPACITY_STATUSES = {404, 429}


def _model_chain() -> list:
    """The primary model followed by the configured fallbacks, de-duplicated."""
    chain = [Settings.MODEL_NAME, *getattr(Settings, "LLM_FALLBACK_MODELS", [])]
    seen: set = set()
    return [m for m in chain if m and not (m in seen or seen.add(m))]


def _is_capacity_error(exc: Exception) -> bool:
    code = getattr(exc, "code", None)
    if isinstance(code, int) and (code in _CAPACITY_STATUSES or code >= 500):
        return True
    if isinstance(exc, TimeoutError) or "timeout" in type(exc).__name__.lower():
        return True
    text = str(exc)
    return any(
        s in text
        for s in ("UNAVAILABLE", "RESOURCE_EXHAUSTED", "NOT_FOUND", "DEADLINE_EXCEEDED")
    )
