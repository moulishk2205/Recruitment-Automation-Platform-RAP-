"""
Inbound authentication for the RAP AI Service.

The backend authenticates with a static bearer token::

    authorization: Bearer <AI_SERVICE_API_KEY>

set in RAP_Backend/packages/integrations/src/http/http-client.ts. The value here
must match the backend's ``AI_SERVICE_API_KEY`` exactly.

When ``AI_SERVICE_API_KEY`` is empty, authentication is disabled. That is a
deliberate local-development affordance and is surfaced honestly by ``/health``
(``authEnabled: false``) and warned about at startup — it is never silently on.
"""

from __future__ import annotations

import secrets
from typing import Optional

from fastapi import Header

from core.errors import UnauthorizedError
from shared.config import Settings


def _extract_bearer(header_value: Optional[str]) -> Optional[str]:
    """Pull the token out of an ``Authorization: Bearer <token>`` header."""
    if not header_value:
        return None
    parts = header_value.strip().split(None, 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return None
    token = parts[1].strip()
    return token or None


async def require_api_key(authorization: Optional[str] = Header(default=None)) -> None:
    """
    FastAPI dependency enforcing the shared bearer token.

    Uses ``secrets.compare_digest`` so comparison time does not depend on how
    many leading characters matched, which would otherwise let an attacker
    recover the token byte by byte.
    """
    if not Settings.auth_enabled():
        return

    token = _extract_bearer(authorization)
    if token is None:
        raise UnauthorizedError("Missing Authorization: Bearer <token> header.")

    if not secrets.compare_digest(token, Settings.AI_SERVICE_API_KEY):
        # Deliberately does not say whether the token was malformed or merely
        # wrong — that distinction is useful only to an attacker.
        raise UnauthorizedError()
