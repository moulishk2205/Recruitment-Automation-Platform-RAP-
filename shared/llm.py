"""
Gemini client construction for the RAP AI Service.

Uses the `google-genai` SDK (``from google import genai``). Note this is a
different package from the legacy `google-generativeai` SDK; only google-genai
is a dependency of this project.

The client is built lazily and cached, so importing this module never requires a
credential — validation happens on first real use.
"""

from __future__ import annotations

from functools import lru_cache

from google import genai

from shared.config import Settings, require_llm_config


@lru_cache(maxsize=1)
def get_client() -> "genai.Client":
    """
    Return a configured, process-wide Gemini client.

    Raises
    ------
    ValueError
        If ``GOOGLE_API_KEY`` is not configured. This is deliberate: a missing
        credential must fail loudly at the point of use rather than silently
        degrading into fabricated output.
    """
    require_llm_config()
    return genai.Client(api_key=Settings.GOOGLE_API_KEY)


def reset_client_cache() -> None:
    """Clear the cached client. Used by tests that swap configuration."""
    get_client.cache_clear()
