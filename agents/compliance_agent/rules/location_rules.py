"""
Enterprise Location Compliance Rule

This module validates whether the candidate's preferred
work location aligns with the Job Description.

Responsibilities
----------------
1. Validate location requirement.
2. Compare candidate preferred location.
3. Support remote positions.
4. Produce deterministic compliance score.
"""

from __future__ import annotations

from shared.schemas import RequirementSchema, ResumeSchema
from shared.compliance_config import LOCATION_CONFIG

from .base_rule import BaseRule
from .models import RuleCategory, RuleResult, RuleSeverity


class LocationRule(BaseRule):
    """
    Enterprise location validation rule.
    """

    RULE_NAME = "Location Rule"
    CATEGORY = RuleCategory.LOCATION

    def evaluate(
        self,
        requirement: RequirementSchema,
        resume: ResumeSchema,
    ) -> RuleResult:

        self.log_start()

        required_location = requirement.location
        candidate_location = resume.location

        # -------------------------------------------------
        # No location requirement
        # -------------------------------------------------

        if not required_location:
            self.log_complete(100.0)
            return self.success()

        # -------------------------------------------------
        # Candidate location missing
        # -------------------------------------------------

        if not candidate_location:
            return self.failure(
                message="Candidate preferred location is missing.",
                severity=RuleSeverity.WARNING,
                suggestion=(
                    "Collect preferred work location before recruiter review."
                ),
            )

        required = required_location.strip().lower()
        candidate = candidate_location.strip().lower()

        score = 100.0
        issues = []

        # -------------------------------------------------
        # Remote jobs
        # -------------------------------------------------

        if required == "remote":
            self.log_complete(score)
            return self.success(score=score)

        # -------------------------------------------------
        # Exact match
        # -------------------------------------------------

        if candidate == required:
            self.log_complete(score)
            return self.success(score=score)

        # -------------------------------------------------
        # Mismatch
        # -------------------------------------------------

        score = LOCATION_CONFIG.mismatch_score

        issues.append(
            self.create_issue(
                message=(
                    f"Candidate prefers '{candidate_location}' "
                    f"but job requires '{required_location}'."
                ),
                severity=RuleSeverity.WARNING,
                suggestion=(
                    "Verify relocation willingness or remote work eligibility."
                ),
            )
        )

        self.log_complete(score)

        return self.partial(
            score=score,
            issues=issues,
        )