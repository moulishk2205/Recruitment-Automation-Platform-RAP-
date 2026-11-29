"""
Error taxonomy for the RAP AI Service.

Every failure the service can produce maps to one of these, each carrying a
stable ``code`` the backend can branch on. Codes are chosen to line up with the
backend's own error vocabulary (packages/shared/src/errors/error-codes.ts),
which already reserves ``AI_SERVICE_ERROR``.

Two rules hold throughout:

* **Never fabricate.** When the service cannot do the work — no context, no LLM
  credential, no provider authorisation — it raises. It does not invent a
  candidate, a score, or an insight to keep a response shape happy.
* **Never leak.** Messages are safe for a client to see: no stack traces, no
  prompts, no credentials, no candidate PII.
"""

from __future__ import annotations

from typing import Any, Dict, Optional


class AiServiceError(Exception):
    """Base error. Carries an HTTP status and a stable machine-readable code."""

    status_code: int = 500
    code: str = "AI_SERVICE_ERROR"

    def __init__(
        self,
        message: str,
        *,
        details: Optional[Dict[str, Any]] = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.details = details or {}


class ContextRequiredError(AiServiceError):
    """
    An identifier-only request arrived with no resolvable context.

    The AI service holds no database — the backend is the system of record — so
    it cannot turn a ``requirementId`` into a requirement on its own. Rather
    than guess, it says exactly which field is missing and how to supply it.
    """

    status_code = 422
    code = "CONTEXT_REQUIRED"

    def __init__(self, missing: str, *, hint: Optional[str] = None) -> None:
        super().__init__(
            f"Cannot fulfil this request without '{missing}'. The AI service has "
            f"no database access; the caller must supply the context inline.",
            details={
                "missingContext": missing,
                "hint": hint
                or f"Include the optional '{missing}' object in the request body.",
            },
        )


class LlmNotConfiguredError(AiServiceError):
    """No LLM credential is present, and the operation genuinely requires one."""

    status_code = 503
    code = "LLM_NOT_CONFIGURED"

    def __init__(self) -> None:
        super().__init__(
            "The AI service has no LLM credential configured. Set GOOGLE_API_KEY.",
        )


class LlmFailureError(AiServiceError):
    """The LLM was reachable but did not produce a usable result."""

    status_code = 502
    code = "LLM_FAILURE"


class ProviderNotConfiguredError(AiServiceError):
    """
    A sourcing provider was requested but holds no authorised credentials.

    Deliberately an error rather than an empty result: an empty candidate list
    is indistinguishable from "searched and found nobody", and that ambiguity is
    exactly the fake-completion the charter forbids.
    """

    status_code = 503
    code = "PROVIDER_NOT_CONFIGURED"

    def __init__(self, provider: str) -> None:
        super().__init__(
            f"Sourcing provider '{provider}' is not configured with authorised "
            f"credentials. It has NOT been queried.",
            details={"provider": provider},
        )


class ValidationFailedError(AiServiceError):
    """Input passed schema validation but failed a semantic business rule."""

    status_code = 422
    code = "VALIDATION_FAILED"


class UnauthorizedError(AiServiceError):
    """Missing or invalid bearer token."""

    status_code = 401
    code = "UNAUTHORIZED"

    def __init__(self, message: str = "Missing or invalid bearer token.") -> None:
        super().__init__(message)


class PayloadTooLargeError(AiServiceError):
    """The request body is larger than the endpoint accepts."""

    status_code = 413
    code = "PAYLOAD_TOO_LARGE"
