"""
Enterprise Notice Period Compliance Rule

This module validates whether the candidate's notice period
aligns with the hiring requirements.

Responsibilities
----------------
1. Validate candidate notice period.
2. Compare against JD requirement.
3. Apply configurable thresholds.
4. Produce deterministic compliance score.
"""

from __future__ import annotations

from shared.schemas import RequirementSchema, ResumeSchema
from shared.compliance_config import NOTICE_CONFIG
from shared.notice_period import parse_notice_period_days

from .base_rule import BaseRule
from .models import RuleCategory, RuleResult, RuleSeverity


class NoticePeriodRule(BaseRule):
    """
    Enterprise notice period validation rule.
    """

    RULE_NAME = "Notice Period Rule"
    CATEGORY = RuleCategory.NOTICE_PERIOD

    def evaluate(
        self,
        requirement: RequirementSchema,
        resume: ResumeSchema,
    ) -> RuleResult:

        self.log_start()

        required_notice = requirement.notice_period
        candidate_notice = resume.notice_period

        # -------------------------------------------------
        # No notice period requirement
        # -------------------------------------------------

        if required_notice is None:
            self.log_complete(100.0)
            return self.success()

        # -------------------------------------------------
        # Candidate notice period missing
        # -------------------------------------------------

        if candidate_notice is None:
            return self.failure(
                message="Candidate notice period is missing.",
                severity=RuleSeverity.WARNING,
                suggestion=(
                    "Collect notice period before recruiter review."
                ),
            )

        score = 100.0
        issues = []

        # -------------------------------------------------
        # Normalise both sides to days
        # -------------------------------------------------
        #
        # These fields are free text. Comparing them as strings is not merely
        # imprecise, it is wrong in the unsafe direction: "180 Days" <= "30 Days"
        # is True lexicographically, so a six-month notice period scored a
        # perfect match. Both sides are converted to integer days first.

        required_days = parse_notice_period_days(required_notice)
        candidate_days = parse_notice_period_days(candidate_notice)

        if required_days is None:
            # The requirement itself is unintelligible — nothing to enforce.
            self.log_complete(100.0)
            return self.success()

        if candidate_days is None:
            return self.failure(
                message=(
                    "Candidate notice period could not be interpreted "
                    f"(value: '{candidate_notice}')."
                ),
                severity=RuleSeverity.WARNING,
                suggestion=(
                    "Confirm the notice period in days before recruiter review."
                ),
            )

        # -------------------------------------------------
        # Candidate satisfies requirement
        # -------------------------------------------------

        if candidate_days <= required_days:
            self.log_complete(score)
            return self.success(score=score)

        # -------------------------------------------------
        # Candidate exceeds requirement
        # -------------------------------------------------

        difference = candidate_days - required_days

        if difference <= NOTICE_CONFIG.maximum_notice_days:

            score = 80.0

            issues.append(
                self.create_issue(
                    message=(
                        "Candidate notice period slightly exceeds "
                        "the required joining timeline."
                    ),
                    severity=RuleSeverity.WARNING,
                    suggestion=(
                        "Recruiter may negotiate an early release."
                    ),
                )
            )

        else:

            score = 40.0

            issues.append(
                self.create_issue(
                    message=(
                        "Candidate notice period exceeds the "
                        "acceptable hiring timeline."
                    ),
                    severity=RuleSeverity.ERROR,
                    suggestion=(
                        "Consider another candidate or discuss "
                        "buyout options."
                    ),
                )
            )

        self.log_complete(score)

        return self.partial(
            score=score,
            issues=issues,
        )