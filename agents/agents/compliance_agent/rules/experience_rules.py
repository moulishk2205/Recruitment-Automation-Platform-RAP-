"""
Enterprise Experience Compliance Rule

This module validates whether the candidate satisfies
the experience requirements defined in the Job Description.

Responsibilities
----------------
1. Validate minimum experience.
2. Validate maximum experience (if defined).
3. Handle missing experience information.
4. Produce deterministic compliance scoring.
"""

from __future__ import annotations

from shared.schemas import RequirementSchema, ResumeSchema
from shared.compliance_config import (
    EXPERIENCE_CONFIG,
    MINIMUM_PASS_SCORE,
)

from .base_rule import BaseRule
from .models import RuleCategory, RuleResult, RuleSeverity


class ExperienceRule(BaseRule):
    """
    Enterprise experience validation rule.
    """

    RULE_NAME = "Experience Rule"
    CATEGORY = RuleCategory.EXPERIENCE

    def evaluate(
        self,
        requirement: RequirementSchema,
        resume: ResumeSchema,
    ) -> RuleResult:
        """
        Evaluate candidate experience compliance.
        """

        self.log_start()

        required_min = requirement.experience_min
        required_max = requirement.experience_max
        candidate = resume.total_experience

        # -------------------------------------------------
        # No experience requirement
        # -------------------------------------------------

        if required_min is None and required_max is None:
            self.log_complete(100.0)
            return self.success()

        # -------------------------------------------------
        # Candidate experience missing
        # -------------------------------------------------

        if candidate is None:
            return self.failure(
                message="Candidate experience information is missing.",
                severity=RuleSeverity.ERROR,
                suggestion="Resume should include total years of experience.",
            )

        # -------------------------------------------------
        # Invalid experience
        # -------------------------------------------------

        if candidate < 0:
            return self.failure(
                message="Candidate experience cannot be negative.",
                severity=RuleSeverity.CRITICAL,
            )

        score = 100.0
        issues = []

        # -------------------------------------------------
        # Minimum Experience Validation
        # -------------------------------------------------

        if required_min is not None and candidate < required_min:

            shortage = required_min - candidate

            deduction = (
                shortage *
                EXPERIENCE_CONFIG.deduction_per_year
            )

            score -= deduction

            issues.append(
                self.create_issue(
                    message=(
                        f"Candidate is "
                        f"{shortage:.1f} year(s) below "
                        f"minimum experience."
                    ),
                    severity=RuleSeverity.WARNING,
                    suggestion=(
                        "Recruiter may consider candidate "
                        "if other qualifications are strong."
                    ),
                )
            )

        # -------------------------------------------------
        # Maximum Experience Validation
        # -------------------------------------------------

        if required_max is not None and candidate > required_max:

            issues.append(
                self.create_issue(
                    message=(
                        f"Candidate exceeds maximum "
                        f"experience requirement "
                        f"({required_max} years)."
                    ),
                    severity=RuleSeverity.INFO,
                    suggestion=(
                        "Verify whether overqualified "
                        "candidates are acceptable."
                    ),
                )
            )

        score = max(0.0, min(score, 100.0))
        score = round(score, 2)

        self.log_complete(score)

        if score >= MINIMUM_PASS_SCORE:
            return self.partial(
                score=score,
                issues=issues,
            )

        return self.failure(
            message="Candidate does not satisfy minimum experience requirement.",
            severity=RuleSeverity.ERROR,
            suggestion="Consider candidates with more relevant experience.",
            score=score,
        )