"""
Resume parsing service.

Wraps the existing ``ResumeService`` agent for the HTTP boundary.

The hard rule here is that missing data stays missing. A resume that omits a
phone number yields ``phone=None`` — never a plausible-looking invention. This
data reaches a recruiter as though it were extracted fact, and a hallucinated
contact detail attached to a real person is both useless and harmful.
"""

from __future__ import annotations

from typing import Any, Optional

from core.errors import LlmFailureError, LlmNotConfiguredError, ValidationFailedError
from shared.config import Settings
from shared.exceptions import LLMError, ParsingError
from shared.logger import get_logger
from shared.schemas import ResumeSchema

logger = get_logger(__name__)

# Below this, the input is not a resume — it is a filename, an error string, or
# a truncated upload. Parsing it wastes an LLM call and invites hallucination.
_MIN_RESUME_CHARS = 40


class ResumeParsingService:
    """Extract structured candidate data from raw resume text."""

    def __init__(self, agent_service: Optional[Any] = None) -> None:
        self._service = agent_service

    @property
    def service(self) -> Any:
        if self._service is None:
            if not Settings.llm_configured():
                raise LlmNotConfiguredError()
            from agents.resume_agent.service import ResumeService

            self._service = ResumeService()
        return self._service

    def parse(self, raw_text: str) -> ResumeSchema:
        """
        Parse resume text.

        Raises
        ------
        ValidationFailedError
            The text is too short to be a resume.
        LlmNotConfiguredError / LlmFailureError
            As for requirement parsing.
        """
        text = (raw_text or "").strip()

        if len(text) < _MIN_RESUME_CHARS:
            raise ValidationFailedError(
                f"Resume text is too short to parse ({len(text)} characters). "
                "Confirm the document was text-extracted successfully."
            )

        try:
            resume = self.service.extract_resume(text)
        except LLMError as exc:
            raise LlmFailureError(
                "The language model did not return a usable resume."
            ) from exc
        except ParsingError as exc:
            raise LlmFailureError(
                "The language model returned output that did not match the "
                "resume schema."
            ) from exc

        logger.info(
            "resume parsed",
            extra={
                "skills": len(resume.skills),
                # Presence, not value — never log candidate PII.
                "has_email": bool(resume.email),
                "has_phone": bool(resume.phone),
                "experience_known": resume.total_experience is not None,
            },
        )
        return resume
