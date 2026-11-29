"""
Enterprise Location Compliance Rule

This module validates whether the candidate's preferred
work location aligns with the Job Description.

Responsibilities
----------------
1. Validate location requirement.
2. Compare candidate location, however it is written.
3. Support remote positions.
4. Produce deterministic compliance score.

Both location strings are read by the matching agent's
location parser (agents/matching_agent/location.py), so
"Austin, Texas" and "Round Rock, TX (Austin area)" satisfy an
"Austin, TX" job, and the rule never disagrees with the match
score about where a candidate is.
"""

from __future__ import annotations

from agents.matching_agent.location import (
    CANDIDATE_LOCATION_UNKNOWN,
    IN_JOB_AREA,
    NO_JOB_LOCATION,
    REMOTE_ROLE,
    SAME_CITY,
    SAME_STATE,
    WILLING_TO_RELOCATE,
    LocationFit,
    calculate_location_fit,
)
from shared.schemas import RequirementSchema, ResumeSchema
from shared.compliance_config import LOCATION_CONFIG, MINIMUM_PASS_SCORE

from .base_rule import BaseRule
from .models import RuleCategory, RuleResult, RuleSeverity


class LocationRule(BaseRule):
    """
    Enterprise location validation rule.

        remote role, or no job location    pass  100
        same city or metro area            pass  100
        same state, another city           pass   80  warning
        elsewhere, willing to relocate     pass   80  info
        candidate location unknown         pass   50  warning
        elsewhere                          fail   40  warning

    Hybrid roles are location-bound, as in matching. An unknown
    candidate location is a gap to fill before review, not
    evidence of distance, so it warns without failing the rule.
    """

    RULE_NAME = "Location Rule"
    CATEGORY = RuleCategory.LOCATION

    def evaluate(
        self,
        requirement: RequirementSchema,
        resume: ResumeSchema,
    ) -> RuleResult:

        self.log_start()

        fit = calculate_location_fit(requirement, resume)

        # -------------------------------------------------
        # No location requirement
        # -------------------------------------------------

        if fit.reason == NO_JOB_LOCATION:
            self.log_complete(100.0)
            return self.success()

        # -------------------------------------------------
        # Remote jobs
        # -------------------------------------------------

        if fit.reason == REMOTE_ROLE:
            score = LOCATION_CONFIG.remote_match_score
            self.log_complete(score)
            return self.success(score=score)

        # -------------------------------------------------
        # Same city or metro area
        # -------------------------------------------------

        if fit.reason in (SAME_CITY, IN_JOB_AREA):
            score = LOCATION_CONFIG.exact_match_score
            self.log_complete(score)
            return self.success(score=score)

        # -------------------------------------------------
        # Same state, another city
        # -------------------------------------------------

        if fit.reason == SAME_STATE:
            return self._flag(
                fit,
                score=LOCATION_CONFIG.nearby_match_score,
                severity=RuleSeverity.WARNING,
                suggestion=(
                    "Confirm the candidate can commute to the job "
                    "location or will relocate."
                ),
            )

        # -------------------------------------------------
        # Candidate stated they will relocate
        # -------------------------------------------------

        if fit.reason == WILLING_TO_RELOCATE:
            return self._flag(
                fit,
                score=LOCATION_CONFIG.nearby_match_score,
                severity=RuleSeverity.INFO,
                suggestion="Confirm the relocation timeline.",
            )

        # -------------------------------------------------
        # Candidate location missing or names no place
        # -------------------------------------------------

        if fit.reason == CANDIDATE_LOCATION_UNKNOWN:
            return self._flag(
                fit,
                score=MINIMUM_PASS_SCORE,
                severity=RuleSeverity.WARNING,
                suggestion=(
                    "Collect preferred work location before recruiter review."
                ),
            )

        # -------------------------------------------------
        # Mismatch
        # -------------------------------------------------

        return self._flag(
            fit,
            score=LOCATION_CONFIG.mismatch_score,
            severity=RuleSeverity.WARNING,
            suggestion=(
                "Verify relocation willingness or remote work eligibility."
            ),
        )

    def _flag(
        self,
        fit: LocationFit,
        score: float,
        severity: RuleSeverity,
        suggestion: str,
    ) -> RuleResult:
        """
        A scored result with one issue, worded from the
        location fit's note so the rule and the match score
        explain the same locations the same way.
        """

        self.log_complete(score)

        return self.partial(
            score=score,
            issues=[
                self.create_issue(
                    message=fit.note,
                    severity=severity,
                    suggestion=suggestion,
                )
            ],
        )