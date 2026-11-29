"""
Route registration.

Paths are fixed by the backend's HTTP adapter
(RAP_Backend/packages/integrations/src/ai/http-ai-service.client.ts), which
POSTs to ``{AI_SERVICE_BASE_URL}/v1/<name>``. The backend's own ``api/v1``
global prefix is inbound-only and does not apply here, so this service mounts
its routes directly under ``/v1``.
"""

from __future__ import annotations

from fastapi import FastAPI

from api.routes import ai_endpoints, candidate_import, extensions, health


def register_routes(app: FastAPI) -> None:
    """
    Attach every router. Health is unauthenticated; AI routes are not.

    ``ai_endpoints`` holds the eight the backend already calls; ``extensions``
    holds additive capabilities (async sourcing, copilot, interview) that the
    original contract did not cover; ``candidate_import`` holds the recruiter's
    "Add from URL" and "Upload resumes". None of them overlap.
    """
    app.include_router(health.router)
    app.include_router(ai_endpoints.router)
    app.include_router(extensions.router)
    app.include_router(candidate_import.router)
