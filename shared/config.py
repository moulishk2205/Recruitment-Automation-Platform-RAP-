"""
Configuration for the RAP AI Service.

All tunable behaviour lives here and is sourced from the environment — never
hardcoded at a call site. See `.env.example` for the full documented set.

Design note
-----------
Configuration is validated **lazily**, not at import time.

The previous implementation called ``Settings.validate()`` at module import,
which meant merely importing *any* module in this package raised ``ValueError``
when ``GOOGLE_API_KEY`` was absent. That made it impossible to run the test
suite, import the schemas, or start the service in a degraded/health-check-only
mode without a live credential.

The RAP engineering charter (§27) requires the standard test suite to run
without a live Gemini key. Validation therefore happens when an LLM client is
actually constructed — at the point of real use — via :func:`require_llm_config`.
"""

from __future__ import annotations

import os
from typing import List

from dotenv import load_dotenv

# Load .env once, at import. Absent .env is fine — real environments inject vars.
load_dotenv()


def _get_bool(name: str, default: bool = False) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _get_int(name: str, default: int) -> int:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def _get_float(name: str, default: float) -> float:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    try:
        return float(raw)
    except ValueError:
        return default


def _get_list(name: str, default: str = "") -> List[str]:
    raw = os.getenv(name, default) or ""
    return [item.strip() for item in raw.split(",") if item.strip()]


class Settings:
    """Application configuration, read from the environment."""

    # ---- LLM provider -------------------------------------------------------
    GOOGLE_API_KEY = os.getenv("GOOGLE_API_KEY")
    MODEL_NAME = os.getenv("MODEL_NAME", "gemini-2.5-flash")
    TEMPERATURE = _get_float("TEMPERATURE", 0.2)
    MAX_OUTPUT_TOKENS = _get_int("MAX_OUTPUT_TOKENS", 2048)

    LLM_TIMEOUT_SECONDS = _get_int("LLM_TIMEOUT_SECONDS", 30)
    LLM_MAX_RETRIES = _get_int("LLM_MAX_RETRIES", 3)

    # ---- HTTP service layer -------------------------------------------------
    # Must match the backend's AI_SERVICE_API_KEY. Empty disables auth (dev only).
    AI_SERVICE_API_KEY = os.getenv("AI_SERVICE_API_KEY", "")
    AI_SERVICE_HOST = os.getenv("AI_SERVICE_HOST", "0.0.0.0")
    AI_SERVICE_PORT = _get_int("AI_SERVICE_PORT", 8000)

    # ---- Sourcing providers -------------------------------------------------
    SOURCING_ENABLED_PROVIDERS = _get_list(
        "SOURCING_ENABLED_PROVIDERS", "internal,mock"
    )

    # ---- Observability ------------------------------------------------------
    LOG_LEVEL = os.getenv("LOG_LEVEL", "INFO").upper()
    LOG_JSON = _get_bool("LOG_JSON", False)

    # ---- Service identity (returned in every AiResultMeta) ------------------
    SERVICE_VERSION = os.getenv("SERVICE_VERSION", "1.0.0")

    # ---- Test controls ------------------------------------------------------
    # Opt-in flag for tests that hit the real Gemini API.
    LIVE_LLM_TESTS = _get_bool("RAP_LIVE_LLM_TESTS", False)

    @classmethod
    def llm_configured(cls) -> bool:
        """True when a Gemini credential is present. Never raises."""
        return bool(cls.GOOGLE_API_KEY and cls.GOOGLE_API_KEY.strip())

    @classmethod
    def auth_enabled(cls) -> bool:
        """True when the service requires a bearer token on inbound requests."""
        return bool(cls.AI_SERVICE_API_KEY and cls.AI_SERVICE_API_KEY.strip())

    @classmethod
    def validate(cls) -> None:
        """
        Assert that LLM configuration is present.

        Called at the point of real LLM use, not at import. Kept for backward
        compatibility with existing call sites.
        """
        if not cls.llm_configured():
            raise ValueError(
                "GOOGLE_API_KEY is missing. Copy .env.example to .env and set it."
            )


def require_llm_config() -> None:
    """Raise if the LLM is not configured. Call before constructing a client."""
    Settings.validate()
