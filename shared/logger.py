"""
Centralised logging for the RAP AI Service.

Every record automatically carries the in-flight correlation id, so a recruiter
action can be traced across frontend -> backend -> AI service.

Privacy (§28)
-------------
Recruitment data is sensitive. This module actively defends against leaking it:

* ``SecretRedactingFilter`` scrubs anything resembling an API key or bearer
  token from every message before it is emitted.
* Callers must never log prompts, full resumes, or candidate PII. Log ids and
  counts instead — the structured ``extra`` fields exist for exactly that.

Set ``LOG_JSON=true`` for machine-readable output in production.
"""

from __future__ import annotations

import json
import logging
import re
import sys
from typing import Any, Dict

from shared.config import Settings
from shared.context import get_correlation_id


# Fields present on every LogRecord; anything else was supplied via `extra`.
_RESERVED = frozenset(
    logging.LogRecord("", 0, "", 0, "", (), None).__dict__.keys()
) | {"asctime", "message", "taskName"}


# Patterns for credentials that must never reach a log sink.
_SECRET_PATTERNS = [
    re.compile(r"\bAIza[0-9A-Za-z_\-]{20,}"),          # Google API key (legacy)
    re.compile(r"\bAQ\.[0-9A-Za-z_\-]{20,}"),           # Google API key (current)
    re.compile(r"(?i)\bbearer\s+[0-9A-Za-z._\-]{8,}"),  # Bearer tokens
    re.compile(r"(?i)(api[_-]?key\"?\s*[:=]\s*\"?)([^\s\",}]{8,})"),
]


class SecretRedactingFilter(logging.Filter):
    """Redact credential-shaped substrings from log messages."""

    def filter(self, record: logging.LogRecord) -> bool:
        try:
            message = record.getMessage()
        except Exception:  # pragma: no cover - defensive
            return True

        redacted = message
        for pattern in _SECRET_PATTERNS:
            if pattern.groups >= 2:
                redacted = pattern.sub(r"\1[REDACTED]", redacted)
            else:
                redacted = pattern.sub("[REDACTED]", redacted)

        if redacted != message:
            record.msg = redacted
            record.args = ()
        return True


def _extras(record: logging.LogRecord) -> Dict[str, Any]:
    """Structured fields the caller attached via ``extra=``."""
    return {k: v for k, v in record.__dict__.items() if k not in _RESERVED}


class JsonFormatter(logging.Formatter):
    """One JSON object per line — suited to log aggregators."""

    def format(self, record: logging.LogRecord) -> str:
        payload: Dict[str, Any] = {
            "timestamp": self.formatTime(record, "%Y-%m-%dT%H:%M:%S"),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }

        correlation_id = get_correlation_id()
        if correlation_id:
            payload["correlation_id"] = correlation_id

        payload.update(_extras(record))

        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)

        return json.dumps(payload, default=str)


class HumanFormatter(logging.Formatter):
    """Readable single-line output for local development."""

    def format(self, record: logging.LogRecord) -> str:
        base = super().format(record)

        correlation_id = get_correlation_id()
        if correlation_id:
            base = f"{base} | cid={correlation_id}"

        extras = _extras(record)
        if extras:
            rendered = " ".join(f"{k}={v}" for k, v in sorted(extras.items()))
            base = f"{base} | {rendered}"

        return base


def get_logger(name: str) -> logging.Logger:
    """
    Return a configured logger.

    Idempotent: repeated calls for the same name reuse the existing handler
    rather than stacking duplicates.
    """
    logger = logging.getLogger(name)

    if logger.handlers:
        return logger

    logger.setLevel(getattr(logging, Settings.LOG_LEVEL, logging.INFO))

    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(
        JsonFormatter()
        if Settings.LOG_JSON
        else HumanFormatter(
            "[%(asctime)s] %(levelname)s | %(name)s | %(message)s",
            "%Y-%m-%d %H:%M:%S",
        )
    )
    handler.addFilter(SecretRedactingFilter())

    logger.addHandler(handler)
    # Handled here; don't double-emit through the root logger.
    logger.propagate = False

    return logger
