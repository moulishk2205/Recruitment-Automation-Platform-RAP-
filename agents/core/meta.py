"""
Provenance stamping.

Every AI result the backend receives must carry an ``AiResultMeta`` identifying
the model and version that produced it. That is not decoration — the backend
treats AI output as versioned, auditable *recommendations*, and a recruiter must
be able to ask "what produced this?" about any score or draft on their screen.

Centralised here so no endpoint can forget it or fill it in inconsistently.
"""

from __future__ import annotations

from datetime import datetime, timezone

from api.contracts import AiResultMeta
from shared.config import Settings
from shared.context import get_correlation_id


def utc_now_iso() -> str:
    """Current UTC time, ISO-8601 with a trailing Z (what the backend expects)."""
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def build_meta(model: str = "") -> AiResultMeta:
    """
    Build result provenance for the in-flight request.

    Parameters
    ----------
    model:
        The model that produced the result. Defaults to the configured LLM.
        Deterministic endpoints pass an explicit marker such as
        ``"deterministic"`` so a reader can tell rule-based output from
        generated output at a glance.
    """
    return AiResultMeta(
        model=model or Settings.MODEL_NAME,
        version=Settings.SERVICE_VERSION,
        generated_at=utc_now_iso(),
        correlation_id=get_correlation_id(),
    )


# Marker for results produced entirely by deterministic rules, with no LLM
# involvement. Keeps the audit trail honest about what was actually generated.
DETERMINISTIC = "deterministic"
