"""
Health endpoints.

Deliberately unauthenticated so orchestrators and the backend's own integration
health probe can reach them. The payload reports configuration *state* — never
configuration *values* — so it is safe to expose: it says whether a credential
is present, never what it is.
"""

from __future__ import annotations

from fastapi import APIRouter

from api.contracts import HealthResult
from shared.config import Settings

router = APIRouter(tags=["health"])


def _health() -> HealthResult:
    return HealthResult(
        status="ok",
        service="rap-ai-service",
        version=Settings.SERVICE_VERSION,
        llm_configured=Settings.llm_configured(),
        auth_enabled=Settings.auth_enabled(),
        enabled_sourcing_providers=Settings.SOURCING_ENABLED_PROVIDERS,
    )


@router.get("/health", response_model=HealthResult, summary="Liveness probe")
async def health() -> HealthResult:
    return _health()


@router.get("/v1/health", response_model=HealthResult, summary="Liveness probe")
async def health_v1() -> HealthResult:
    """Same payload under /v1, for callers that prefix every path."""
    return _health()
