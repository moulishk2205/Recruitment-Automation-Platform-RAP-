"""
Request-scoped context for the RAP AI Service.

Mirrors the backend's ``RequestContextStore`` (packages/shared/src/context) so a
single correlation id flows end to end:

    Frontend  ->  Backend  ->  [x-request-id]  ->  AI Service  ->  logs

Implemented with :mod:`contextvars`, so the value is isolated per async task.
This matters for correctness, not just tidiness: a module-level global would
leak one request's id — and therefore one recruiter's audit trail — into a
concurrently-served request.
"""

from __future__ import annotations

import uuid
from contextvars import ContextVar, Token
from typing import Optional

# The correlation id for the in-flight request. None outside a request.
_correlation_id: ContextVar[Optional[str]] = ContextVar(
    "rap_correlation_id", default=None
)


def get_correlation_id() -> Optional[str]:
    """Return the in-flight request's correlation id, if any."""
    return _correlation_id.get()


def set_correlation_id(value: Optional[str]) -> Token:
    """
    Bind a correlation id to the current context.

    Returns the token needed to restore the previous value.
    """
    return _correlation_id.set(value)


def reset_correlation_id(token: Token) -> None:
    """Restore the correlation id captured before :func:`set_correlation_id`."""
    _correlation_id.reset(token)


def new_correlation_id() -> str:
    """Generate a fresh correlation id for requests that arrive without one."""
    return str(uuid.uuid4())
