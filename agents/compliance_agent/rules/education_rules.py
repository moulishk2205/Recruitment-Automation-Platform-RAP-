"""
Enterprise Education Compliance Rule

This module validates whether the candidate satisfies
the education requirements defined in the Job Description.

Responsibilities
----------------
1. Validate required education.
2. Normalize education names.
3. Compare candidate education.
4. Produce deterministic compliance score.
"""

from __future__ import annotations

from shared.schemas import RequirementSchema, ResumeSchema
from shared.education_mapper import EducationMapper

from .base_rule import BaseRule
from .models import RuleCategory, RuleResult, RuleSeverity


class EducationRule(BaseRule):
    """
    Enterprise education validation rule.
    """

    RULE_NAME = "Education Rule"
    CATEGORY = RuleCategory.EDUCATION

    def evaluate(
        self,
        requirement: RequirementSchema,
        resume: ResumeSchema,
    ) -> RuleResult:
        """
        Evaluate candidate education compliance.
        """

        self.log_start()

        required = set(
            EducationMapper.normalize_list(
                requirement.education
            )
        )

        candidate = set(
            EducationMapper.normalize_list(
                resume.education
            )
        )

        # -------------------------------------------------
        # No education requirement
        # -------------------------------------------------

        if not required:
            self.log_complete(100.0)
            return self.success()

        # -------------------------------------------------
        # Resume missing education
        # -------------------------------------------------

        if not candidate:
            return self.failure(
                message="Candidate education information is missing.",
                severity=RuleSeverity.ERROR,
                suggestion=(
                    "Resume should include educational qualifications."
                ),
            )

        matched = required & candidate

        # -------------------------------------------------
        # Perfect match
        # -------------------------------------------------

        if matched:
            self.log_complete(100.0)
            return self.success()

        # -------------------------------------------------
        # No matching qualification
        # -------------------------------------------------

        issues = [
            self.create_issue(
                message="Required education qualification not found.",
                severity=RuleSeverity.ERROR,
                suggestion=(
                    "Verify whether equivalent qualifications "
                    "are acceptable."
                ),
            )
        ]

        self.log_complete(0.0)

        # `partial` (not `failure`) because this branch already built its own
        # issue list. `failure` takes a message and constructs the issue itself;
        # calling it with `issues=` raised TypeError on every non-matching
        # qualification, which broke the whole compliance run.
        return self.partial(
            score=0.0,
            issues=issues,
        )