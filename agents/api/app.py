"""
FastAPI application for the RAP AI Service.

This is the integration surface the RAP backend calls. Route paths are dictated
by the backend's already-shipped HTTP adapter
(RAP_Backend/packages/integrations/src/ai/http-ai-service.client.ts) and are not
ours to choose::

    POST {AI_SERVICE_BASE_URL}/v1/parse-requirement
    POST {AI_SERVICE_BASE_URL}/v1/parse-resume
    POST {AI_SERVICE_BASE_URL}/v1/match-candidates
    POST {AI_SERVICE_BASE_URL}/v1/enrich-candidate
    POST {AI_SERVICE_BASE_URL}/v1/boolean-search
    POST {AI_SERVICE_BASE_URL}/v1/compliance-risk
    POST {AI_SERVICE_BASE_URL}/v1/communication-draft
    POST {AI_SERVICE_BASE_URL}/v1/analytics-insight

Run with::

    uvicorn api.app:app --host 0.0.0.0 --port 8000
"""

from __future__ import annotations

import asyncio

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from api.contracts import ErrorResponse
from api.middleware import CorrelationIdMiddleware
from core.errors import AiServiceError
from shared.config import Settings
from shared.context import get_correlation_id
from shared.logger import get_logger

logger = get_logger(__name__)

DESCRIPTION = """
Specialised AI layer for the Recruitment Automation Platform.

**Boundaries.** The RAP backend owns persistence, authentication, RBAC and the
recruiter workflow. This service holds no database and makes no autonomous
decisions — it returns versioned, auditable *recommendations* that a human
reviews. Deterministic scoring is never overridden by the LLM.
""".strip()


def _error_response(
    status_code: int,
    code: str,
    message: str,
    details: dict = None,
) -> JSONResponse:
    """Render the shared error envelope. Never includes a stack trace."""
    body = ErrorResponse(
        status_code=status_code,
        code=code,
        message=message,
        trace_id=get_correlation_id(),
        details=details,
    )
    return JSONResponse(
        status_code=status_code,
        content=body.model_dump(by_alias=True, exclude_none=True),
    )


def create_app() -> FastAPI:
    """Build the application. A factory so tests can construct isolated apps."""
    app = FastAPI(
        title="RAP AI Service",
        description=DESCRIPTION,
        version=Settings.SERVICE_VERSION,
    )

    app.add_middleware(CorrelationIdMiddleware)

    # ---- Exception handling -------------------------------------------------

    @app.exception_handler(AiServiceError)
    async def _handle_ai_error(_: Request, exc: AiServiceError) -> JSONResponse:
        # Expected, well-typed failures: log at warning, no traceback.
        logger.warning(
            "Request failed",
            extra={"error_code": exc.code, "status": exc.status_code},
        )
        return _error_response(
            exc.status_code, exc.code, exc.message, exc.details or None
        )

    @app.exception_handler(RequestValidationError)
    async def _handle_validation(
        _: Request, exc: RequestValidationError
    ) -> JSONResponse:
        # Field-level detail helps the backend team fix a bad call quickly.
        fields = [
            {
                "field": ".".join(str(p) for p in err.get("loc", ()) if p != "body"),
                "message": err.get("msg", ""),
            }
            for err in exc.errors()
        ]
        logger.warning("Request validation failed", extra={"field_count": len(fields)})
        return _error_response(
            422,
            "VALIDATION_FAILED",
            "Request body failed validation.",
            {"fields": fields},
        )

    @app.exception_handler(Exception)
    async def _handle_unexpected(_: Request, exc: Exception) -> JSONResponse:
        # Log the type for debugging, but never return internals to the caller.
        logger.error(
            "Unhandled error", extra={"error_type": type(exc).__name__}, exc_info=True
        )
        return _error_response(
            500, "AI_SERVICE_ERROR", "An unexpected internal error occurred."
        )

    # ---- Routes -------------------------------------------------------------

    # Imported here rather than at module scope so route modules can import
    # from `api` without a circular import at startup.
    from api.routes import register_routes

    register_routes(app)

    # ---- Startup ------------------------------------------------------------

    @app.on_event("startup")
    async def _startup() -> None:
        logger.info(
            "RAP AI Service starting",
            extra={
                "version": Settings.SERVICE_VERSION,
                "model": Settings.MODEL_NAME,
                "llm_configured": Settings.llm_configured(),
                "auth_enabled": Settings.auth_enabled(),
            },
        )
        if not Settings.auth_enabled():
            logger.warning(
                "AI_SERVICE_API_KEY is empty — inbound authentication is DISABLED. "
                "Acceptable for local development only; never in a deployed "
                "environment."
            )
        if not Settings.llm_configured():
            logger.warning(
                "GOOGLE_API_KEY is not set — LLM-backed endpoints will return "
                "LLM_NOT_CONFIGURED. Deterministic endpoints remain available."
            )

        # Keep the Hacker News page cache warm. A cold fetch honours HN's
        # robots.txt crawl delay and takes minutes; doing it here means a
        # recruiter's sourcing run almost always reads cached pages.
        enabled = {p.lower() for p in Settings.SOURCING_ENABLED_PROVIDERS}
        if "hacker_news" in enabled and Settings.HN_PREFETCH_INTERVAL_HOURS > 0:
            app.state.hn_prefetch = asyncio.create_task(_prefetch_hacker_news())

    @app.on_event("shutdown")
    async def _shutdown() -> None:
        task = getattr(app.state, "hn_prefetch", None)
        if task is not None:
            task.cancel()

    return app


async def _prefetch_hacker_news() -> None:
    """Refresh the HN cache now, then every HN_PREFETCH_INTERVAL_HOURS."""
    from providers.hacker_news_source import HackerNewsSource

    while True:
        try:
            cached = await HackerNewsSource().refresh_cache()
            logger.info("HN cache refreshed in the background", extra={"threads": cached})
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001 — a failed refresh only means a slower run
            logger.warning("HN background refresh failed", extra={"error_type": type(exc).__name__})
        await asyncio.sleep(Settings.HN_PREFETCH_INTERVAL_HOURS * 3600)


app = create_app()
