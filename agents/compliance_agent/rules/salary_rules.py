"""
Enterprise Salary Compliance Rule

This module validates whether the candidate's salary
expectation aligns with the Job Description salary range.

Responsibilities
----------------
1. Validate salary expectation.
2. Compare against JD salary range.
3. Apply configurable tolerance.
4. Produce deterministic compliance score.
"""

from __future__ import annotations

from shared.schemas import RequirementSchema, ResumeSchema
from shared.compliance_config import SALARY_CONFIG

from .base_rule import BaseRule
from .models import RuleCategory, RuleResult, RuleSeverity


class SalaryRule(BaseRule):
    """
    Enterprise salary validation rule.
    """

    RULE_NAME = "Salary Rule"
    CATEGORY = RuleCategory.SALARY

    def evaluate(
        self,
        requirement: RequirementSchema,
        resume: ResumeSchema,
    ) -> RuleResult:

        self.log_start()

        minimum = requirement.salary_min
        maximum = requirement.salary_max
        expected = resume.expected_salary

        # -------------------------------------------------
        # Salary not defined in JD
        # -------------------------------------------------

        if minimum is None and maximum is None:
            self.log_complete(100.0)
            return self.success()

        # -------------------------------------------------
        # Candidate salary missing
        # -------------------------------------------------

        if expected is None:
            return self.failure(
                message="Candidate expected salary is missing.",
                severity=RuleSeverity.WARNING,
                suggestion=(
                    "Collect expected salary before recruiter review."
                ),
            )

        score = 100.0
        issues = []

        # -------------------------------------------------
        # Below minimum salary
        # -------------------------------------------------

        if minimum is not None and expected < minimum:

            issues.append(
                self.create_issue(
                    message=(
                        "Candidate expected salary is below "
                        "the advertised salary range."
                    ),
                    severity=RuleSeverity.INFO,
                    suggestion=(
                        "Verify whether salary expectations "
                        "are correct."
                    ),
                )
            )

        # -------------------------------------------------
        # Above maximum salary
        # -------------------------------------------------

        if maximum is not None and expected > maximum:

            difference = expected - maximum

            tolerance = (
                maximum *
                SALARY_CONFIG.tolerance_percent
                / 100
            )

            if difference <= tolerance:

                score = 80.0

                issues.append(
                    self.create_issue(
                        message=(
                            "Candidate salary expectation is "
                            "slightly above the budget."
                        ),
                        severity=RuleSeverity.WARNING,
                        suggestion=(
                            "Salary negotiation may be required."
                        ),
                    )
                )

            else:

                score = 40.0

                issues.append(
                    self.create_issue(
                        message=(
                            "Candidate salary expectation exceeds "
                            "the approved budget."
                        ),
                        severity=RuleSeverity.ERROR,
                        suggestion=(
                            "Recruiter should review budget approval "
                            "or consider another candidate."
                        ),
                    )
                )

        self.log_complete(score)

        if issues:
            return self.partial(
                score=score,
                issues=issues,
            )

        return self.success(score=100.0)