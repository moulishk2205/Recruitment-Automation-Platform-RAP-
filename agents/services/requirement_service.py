"""
Requirement parsing service.

Wraps the existing ``RequirementService`` agent with the resilience the HTTP
boundary needs: a clear error when no LLM credential is configured, and
normalisation of the US-staffing enum fields before the result leaves the
service.
"""

from __future__ import annotations

from typing import Any, Optional

from core.enums import normalize_tax_terms, normalize_work_authorizations
from core.errors import LlmFailureError, LlmNotConfiguredError
from shared.config import Settings
from shared.exceptions import LLMError, ParsingError
from shared.logger import get_logger
from shared.schemas import RequirementSchema

logger = get_logger(__name__)


class RequirementParsingService:
    """Extract a structured requirement from raw job-description text."""

    def __init__(self, agent_service: Optional[Any] = None) -> None:
        # Injectable so tests can supply a fake without a credential.
        self._service = agent_service

    @property
    def service(self) -> Any:
        if self._service is None:
            if not Settings.llm_configured():
                raise LlmNotConfiguredError()
            from agents.requirement_agent.service import RequirementService

            self._service = RequirementService()
        return self._service

    def parse(
        self,
        raw_text: str,
        *,
        timeout_seconds: Optional[int] = None,
        max_retries: Optional[int] = None,
    ) -> RequirementSchema:
        """
        Parse a job description.

        Raises
        ------
        LlmNotConfiguredError
            No credential is available.
        LlmFailureError
            The model failed, or returned output that could not be validated.
            Never a partially-invented requirement.
        """
        try:
            requirement = self.service.extract_requirement(
                raw_text, timeout_seconds=timeout_seconds, max_retries=max_retries
            )
        except LLMError as exc:
            raise LlmFailureError(
                "The language model did not return a usable requirement."
            ) from exc
        except ParsingError as exc:
            # Malformed JSON or a schema violation. Surface it rather than
            # salvaging a partial requirement — a half-parsed skill list would
            # silently distort every downstream match score.
            raise LlmFailureError(
                "The language model returned output that did not match the "
                "requirement schema."
            ) from exc

        # The model is instructed to emit canonical enum values, but instruction
        # is not a guarantee. Normalising here means an unrecognised value is
        # dropped rather than forwarded to the backend, where it would fail
        # validation and take the whole request with it.
        requirement.work_authorizations = normalize_work_authorizations(
            requirement.work_authorizations
        )
        requirement.tax_terms = normalize_tax_terms(requirement.tax_terms)

        logger.info(
            "requirement parsed",
            extra={
                "mandatory_skills": len(requirement.mandatory_skills),
                "preferred_skills": len(requirement.preferred_skills),
                "work_authorizations": len(requirement.work_authorizations),
                "tax_terms": len(requirement.tax_terms),
            },
        )
        return requirement
