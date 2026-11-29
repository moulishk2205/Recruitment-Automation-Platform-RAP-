"""
Enterprise Compliance Parser

Validates and prepares data for the Compliance Service.

Responsibilities
----------------
1. Validate input schemas.
2. Normalize missing values.
3. Return validated objects.
"""

from __future__ import annotations

from typing import Tuple

from shared.schemas import RequirementSchema, ResumeSchema


class ComplianceParser:
    """
    Validates inputs before compliance evaluation.
    """

    def parse(
        self,
        requirement: RequirementSchema,
        resume: ResumeSchema,
    ) -> Tuple[RequirementSchema, ResumeSchema]:
        """
        Validate and normalize compliance inputs.
        """

        if requirement is None:
            raise ValueError("RequirementSchema cannot be None.")

        if resume is None:
            raise ValueError("ResumeSchema cannot be None.")

        return (
            self._normalize_requirement(requirement),
            self._normalize_resume(resume),
        )

    def _normalize_requirement(
        self,
        requirement: RequirementSchema,
    ) -> RequirementSchema:
        """
        Normalize RequirementSchema.
        """

        requirement.mandatory_skills = (
            requirement.mandatory_skills or []
        )

        requirement.preferred_skills = (
            requirement.preferred_skills or []
        )

        requirement.education = (
            requirement.education or []
        )

        requirement.certifications = (
            requirement.certifications or []
        )

        return requirement

    def _normalize_resume(
        self,
        resume: ResumeSchema,
    ) -> ResumeSchema:
        """
        Normalize ResumeSchema.
        """

        resume.skills = resume.skills or []

        resume.education = resume.education or []

        resume.certifications = (
            resume.certifications or []
        )

        return resume