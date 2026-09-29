"""
Correlation-id middleware.

The backend propagates ``x-request-id`` on every outbound call
(RAP_Backend/packages/integrations/src/http/http-client.ts). This middleware
binds that id to the request context so every log line the AI service emits can
be joined against the backend's trace, and echoes it back on the response.

Requests that arrive without an id are assigned one rather than left untraceable.
"""

from __future__ import annotations

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response

from shared.context import (
    new_correlation_id,
    reset_correlation_id,
    set_correlation_id,
)

CORRELATION_HEADER = "x-request-id"


class CorrelationIdMiddleware(BaseHTTPMiddleware):
    """Bind the inbound correlation id for the lifetime of the request."""

    async def dispatch(self, request: Request, call_next) -> Response:
        incoming = request.headers.get(CORRELATION_HEADER)
        correlation_id = (incoming or "").strip() or new_correlation_id()

        token = set_correlation_id(correlation_id)
        try:
            response = await call_next(request)
        finally:
            # Reset even on failure, so the id cannot bleed into the next
            # request served by this worker.
            reset_correlation_id(token)

        response.headers[CORRELATION_HEADER] = correlation_id
        return response
