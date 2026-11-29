"""
Compliance engine tests.

This file was previously **empty** while compliance was reported as ~90%
complete. In reality every evaluation raised, because three defects made the
rule engine unrunnable:

1. ``EducationRule`` called ``failure(issues=...)``, a parameter that does not
   exist -> ``TypeError``.
2. ``ConfidenceReport`` required ``explanation``, which ``ConfidenceEngine``
   never supplied -> ``ValidationError``.
3. ``NoticePeriodRule`` compared free-text periods as strings, so
   ``"180 Days" <= "30 Days"`` was True and did arithmetic on ``Optional[str]``.

The regression tests below pin all three.

**Scope.** This engine is *advisory*. The authoritative compliance gate is
``evaluateCompliance()`` in the backend
(``RAP_Backend/services/compliance/src/domain/compliance-engine.ts``), which
blocks submission. Nothing here may override it.
"""

from __future__ import annotations

import pytest

from agents.compliance_agent.rules.confidence import ConfidenceEngine
from agents.compliance_agent.rules.location_rules import LocationRule
from agents.compliance_agent.rules.models import ComplianceReport, RuleSeverity
from agents.compliance_agent.rules.rule_engine import RuleEngine
from agents.compliance_agent.service import ComplianceService
from shared.compliance_config import LOCATION_CONFIG, MINIMUM_PASS_SCORE
from shared.schemas import RequirementSchema, ResumeSchema


@pytest.fixture()
def service() -> ComplianceService:
    return ComplianceService()


class TestEngineRuns:
    """Regression: the engine must execute at all."""

    def test_evaluation_completes(self, service, java_requirement, strong_candidate):
        result = service.evaluate(java_requirement, strong_candidate)

        assert 0 <= result.overall_score <= 100
        assert result.total_rules > 0
        assert result.passed_rules + result.failed_rules == result.total_rules

    def test_strong_candidate_outscores_weak(
        self, service, java_requirement, strong_candidate, weak_candidate
    ):
        strong = service.evaluate(java_requirement, strong_candidate)
        weak = service.evaluate(java_requirement, weak_candidate)
        assert strong.overall_score > weak.overall_score

    def test_is_deterministic(self, service, java_requirement, strong_candidate):
        """Identical input must always produce an identical score."""
        first = service.evaluate(java_requirement, strong_candidate)
        second = service.evaluate(java_requirement, strong_candidate)
        assert first.overall_score == second.overall_score
        assert first.passed == second.passed


class TestEducationRuleRegression:
    """Regression: the no-match branch raised TypeError."""

    def test_non_matching_education_does_not_raise(self, service, java_requirement):
        candidate = ResumeSchema(
            full_name="Mismatch",
            email="m@example.com",
            phone="1",
            total_experience=4,
            skills=["Java", "Spring Boot", "Microservices"],
            education=["Diploma in Fine Arts"],
            location="Chennai",
        )
        result = service.evaluate(java_requirement, candidate)
        assert result.total_rules > 0

    def test_missing_education_is_handled(self, service, java_requirement):
        candidate = ResumeSchema(
            full_name="No Education",
            email="n@example.com",
            phone="1",
            total_experience=4,
            skills=["Java"],
            education=[],
            location="Chennai",
        )
        result = service.evaluate(java_requirement, candidate)
        assert result.overall_score >= 0


class TestConfidenceEngineRegression:
    """Regression: every ConfidenceReport construction raised ValidationError."""

    def test_confidence_report_builds(self):
        report = ComplianceReport(
            overall_score=90.0, passed_rules=9, failed_rules=1, total_rules=10
        )
        confidence = ConfidenceEngine().evaluate(report)

        assert confidence.confidence_score == 90.0
        assert confidence.confidence_level == "HIGH"
        assert confidence.explanation  # must be populated, not blank
        assert confidence.completion_percentage == 90.0

    @pytest.mark.parametrize(
        "score,expected",
        [(95.0, "HIGH"), (75.0, "MEDIUM"), (40.0, "LOW")],
    )
    def test_confidence_levels(self, score, expected):
        report = ComplianceReport(
            overall_score=score, passed_rules=1, failed_rules=0, total_rules=1
        )
        assert ConfidenceEngine().evaluate(report).confidence_level == expected

    def test_zero_rules_does_not_divide_by_zero(self):
        report = ComplianceReport(
            overall_score=0.0, passed_rules=0, failed_rules=0, total_rules=0
        )
        assert ConfidenceEngine().evaluate(report).completion_percentage == 0.0


class TestNoticePeriodRegression:
    """
    Regression: notice periods were compared as strings.

    ``"180 Days" <= "30 Days"`` is True lexicographically, so a six-month notice
    period scored a perfect match against a 30-day requirement.
    """

    def _evaluate(self, service, required, available):
        requirement = RequirementSchema(
            job_title="Dev", mandatory_skills=["Java"], notice_period=required
        )
        candidate = ResumeSchema(
            full_name="X",
            email="x@example.com",
            phone="1",
            total_experience=5,
            skills=["Java"],
            notice_period=available,
        )
        return service.evaluate(requirement, candidate)

    def test_long_notice_scores_below_short_notice(self, service):
        short = self._evaluate(service, "30 Days", "15 Days")
        long = self._evaluate(service, "30 Days", "180 Days")
        assert long.overall_score < short.overall_score

    def test_unparseable_notice_does_not_crash(self, service):
        result = self._evaluate(service, "30 Days", "whenever I feel like it")
        assert result.total_rules > 0

    def test_missing_candidate_notice_does_not_crash(self, service):
        result = self._evaluate(service, "30 Days", None)
        assert result.total_rules > 0


class TestMissingData:
    """Absent fields must degrade gracefully, never raise."""

    def test_empty_requirement_and_candidate(self, service):
        result = service.evaluate(RequirementSchema(), ResumeSchema())
        assert 0 <= result.overall_score <= 100

    def test_candidate_with_no_skills(self, service, java_requirement):
        candidate = ResumeSchema(
            full_name="Empty", email="e@example.com", phone="1", skills=[]
        )
        result = service.evaluate(java_requirement, candidate)
        assert result.passed is False


class TestRuleEngineDirect:
    def test_returns_a_report(self, java_requirement, strong_candidate):
        report = RuleEngine().evaluate(
            requirement=java_requirement, resume=strong_candidate
        )
        assert report.total_rules == len(report.rule_results)
        assert 0 <= report.overall_score <= 100

    def test_every_rule_result_is_well_formed(
        self, java_requirement, weak_candidate
    ):
        report = RuleEngine().evaluate(
            requirement=java_requirement, resume=weak_candidate
        )
        for result in report.rule_results:
            assert result.rule_name
            assert 0 <= result.score <= 100
            assert isinstance(result.passed, bool)
            # A failing rule must explain itself — an unexplained rejection is
            # not defensible to the candidate it rejects.
            if not result.passed:
                assert result.issues
                assert all(issue.message for issue in result.issues)


class TestLocationRule:
    """
    Location is read the way matching reads it, not compared as raw text.

    The rule used to require an exact string match and ignored work mode, so
    "Austin, Texas" failed an "Austin, TX" role, a remote role listing an office
    city failed anyone elsewhere, and a missing location scored 0 — dragging
    down the 40% compliance share of the final ranking score for candidates
    who were a perfect (or unknown) location fit.
    """

    @staticmethod
    def _evaluate(
        job_location, candidate_location, work_mode=None, willing_to_relocate=None
    ):
        return LocationRule().evaluate(
            requirement=RequirementSchema(location=job_location, work_mode=work_mode),
            resume=ResumeSchema(
                location=candidate_location,
                willing_to_relocate=willing_to_relocate,
            ),
        )

    @pytest.mark.parametrize(
        "candidate_location",
        [
            "Austin, TX",
            "Austin, Texas",
            "austin, tx",
            "Round Rock, TX (Austin area)",
            "Greater Austin Area",
        ],
    )
    def test_same_city_or_metro_passes(self, candidate_location):
        result = self._evaluate("Austin, TX", candidate_location)

        assert result.passed is True
        assert result.score == LOCATION_CONFIG.exact_match_score
        assert result.issues == []

    @pytest.mark.parametrize(
        "job_location, work_mode",
        [
            ("Austin, TX", "Remote"),
            ("Remote", None),
            ("Remote (US)", None),
        ],
    )
    @pytest.mark.parametrize("candidate_location", ["San Francisco, CA", None])
    def test_remote_role_passes_wherever_the_candidate_is(
        self, job_location, work_mode, candidate_location
    ):
        result = self._evaluate(job_location, candidate_location, work_mode)

        assert result.passed is True
        assert result.score == LOCATION_CONFIG.remote_match_score
        assert result.issues == []

    def test_hybrid_role_is_location_bound(self):
        result = self._evaluate("Austin, TX", "San Francisco, CA", "Hybrid")
        assert result.passed is False

    def test_no_job_location_passes(self):
        result = self._evaluate(None, "San Francisco, CA")
        assert result.passed is True
        assert result.score == 100.0

    def test_same_state_passes_with_a_warning(self):
        result = self._evaluate("Austin, TX", "Dallas, TX")

        assert result.passed is True
        assert result.score == LOCATION_CONFIG.nearby_match_score
        [issue] = result.issues
        assert issue.severity == RuleSeverity.WARNING
        assert "Dallas, TX" in issue.message and "Austin, TX" in issue.message

    def test_stated_willingness_to_relocate_passes(self):
        result = self._evaluate(
            "Austin, TX", "San Francisco, CA", willing_to_relocate=True
        )

        assert result.passed is True
        [issue] = result.issues
        assert issue.severity == RuleSeverity.INFO
        assert "willing to relocate" in issue.message

    @pytest.mark.parametrize("candidate_location", [None, "", "Remote", "USA"])
    def test_unknown_candidate_location_warns_without_failing(
        self, candidate_location
    ):
        """Missing data is a gap to fill, not evidence of distance."""
        result = self._evaluate("Austin, TX", candidate_location)

        assert result.passed is True
        assert result.score == MINIMUM_PASS_SCORE
        [issue] = result.issues
        assert issue.severity == RuleSeverity.WARNING
        assert issue.suggestion

    def test_elsewhere_fails_and_explains(self):
        result = self._evaluate("Austin, TX", "San Francisco, CA")

        assert result.passed is False
        assert result.score == LOCATION_CONFIG.mismatch_score
        [issue] = result.issues
        assert issue.severity == RuleSeverity.WARNING
        assert "San Francisco, CA" in issue.message
        assert "Austin, TX" in issue.message

    def test_unwilling_to_relocate_is_still_a_mismatch(self):
        result = self._evaluate(
            "Austin, TX", "San Francisco, CA", willing_to_relocate=False
        )
        assert result.passed is False

    def test_spelling_of_the_same_place_does_not_change_compliance(
        self, service, strong_candidate
    ):
        requirement = RequirementSchema(
            job_title="Java Developer",
            location="Austin, TX",
            mandatory_skills=["Java"],
        )
        results = [
            service.evaluate(
                requirement,
                strong_candidate.model_copy(update={"location": location}),
            )
            for location in (
                "Austin, TX",
                "Austin, Texas",
                "Round Rock, TX (Austin area)",
            )
        ]

        assert len({r.overall_score for r in results}) == 1
        assert len({r.passed for r in results}) == 1
