"""
Requirement extraction tests.

This file was previously **empty** while the Requirement agent was reported as
~85-90% complete — one of the two highest-graded components in the project had
zero test coverage.

Everything here runs against a scripted ``FakeLLM``: no credential, no network,
deterministic.
"""

from __future__ import annotations

import json

import pytest

from core.errors import LlmFailureError, LlmNotConfiguredError
from core.mapping import merge_skills, requirement_to_parse_result
from services.requirement_service import RequirementParsingService
from tests.conftest import make_requirement_service


class TestExtraction:
    def test_extracts_all_fields(self, requirement_llm_json):
        requirement = make_requirement_service(requirement_llm_json).parse("JD text")

        assert requirement.job_title == "Java Developer"
        assert requirement.experience_min == 3
        assert requirement.experience_max == 6
        assert "Java" in requirement.mandatory_skills
        assert "AWS" in requirement.preferred_skills
        assert requirement.location == "Chennai"

    def test_extracts_us_staffing_fields(self, requirement_llm_json):
        """Work authorization and tax term are the compliance-critical fields."""
        requirement = make_requirement_service(requirement_llm_json).parse("JD")

        assert requirement.work_authorizations == ["US_CITIZEN", "GREEN_CARD"]
        assert requirement.tax_terms == ["W2"]

    def test_missing_fields_stay_missing(self):
        """Absent data must never be invented."""
        payload = json.dumps(
            {"job_title": "Developer", "mandatory_skills": ["Python"]}
        )
        requirement = make_requirement_service(payload).parse("JD")

        assert requirement.job_title == "Developer"
        assert requirement.experience_min is None
        assert requirement.location is None
        assert requirement.salary_min is None
        assert requirement.preferred_skills == []

    def test_strips_markdown_fences(self, requirement_llm_json):
        """Models routinely wrap JSON in ```json fences."""
        fenced = f"```json\n{requirement_llm_json}\n```"
        requirement = make_requirement_service(fenced).parse("JD")
        assert requirement.job_title == "Java Developer"


class TestNormalisation:
    def test_non_canonical_enum_values_are_normalised(self):
        """"USC"/"Corp to Corp" must become the backend's exact enum values."""
        payload = json.dumps(
            {
                "job_title": "Dev",
                "work_authorizations": ["USC", "GC", "H-1B"],
                "tax_terms": ["Corp to Corp", "W-2"],
            }
        )
        requirement = make_requirement_service(payload).parse("JD")

        assert requirement.work_authorizations == ["US_CITIZEN", "GREEN_CARD", "H1B"]
        assert requirement.tax_terms == ["C2C", "W2"]

    def test_unrecognised_enum_values_are_dropped(self):
        """
        An unmappable value is discarded, not forwarded.

        Passing it through would fail the backend's validation pipe and take the
        entire request down with it.
        """
        payload = json.dumps(
            {"job_title": "Dev", "work_authorizations": ["MARTIAN_VISA", "USC"]}
        )
        requirement = make_requirement_service(payload).parse("JD")
        assert requirement.work_authorizations == ["US_CITIZEN"]


class TestMalformedOutput:
    def test_invalid_json_raises_llm_failure(self):
        """A broken response must fail loudly, not yield a partial requirement."""
        service = make_requirement_service("this is not json at all")
        with pytest.raises(LlmFailureError):
            service.parse("JD")

    def test_wrong_types_raise_llm_failure(self):
        payload = json.dumps({"job_title": "Dev", "experience_min": "three years"})
        with pytest.raises(LlmFailureError):
            make_requirement_service(payload).parse("JD")

    def test_no_credential_raises_not_configured(self):
        """Without a key the service refuses; it does not degrade to guessing."""
        with pytest.raises(LlmNotConfiguredError):
            RequirementParsingService().parse("JD")


class TestBackendProjection:
    def test_maps_onto_backend_contract(self, requirement_llm_json):
        requirement = make_requirement_service(requirement_llm_json).parse("JD")
        result = requirement_to_parse_result(requirement)

        assert result.title == "Java Developer"
        assert result.min_experience_years == 3
        assert result.work_authorizations == ["US_CITIZEN", "GREEN_CARD"]
        assert result.tax_terms == ["W2"]
        assert result.meta.generated_at

    def test_skills_merge_mandatory_first(self, requirement_llm_json):
        """The backend has one skills list; mandatory must lead."""
        requirement = make_requirement_service(requirement_llm_json).parse("JD")
        merged = merge_skills(requirement)

        assert merged[0] == "Java"
        assert "AWS" in merged
        assert merged.index("Java") < merged.index("AWS")

    def test_skill_merge_deduplicates_case_insensitively(self, java_requirement):
        java_requirement.preferred_skills = ["java", "JAVA", "Kubernetes"]
        merged = merge_skills(java_requirement)

        lowered = [s.lower() for s in merged]
        assert lowered.count("java") == 1
        assert "Kubernetes" in merged

    def test_empty_enums_serialise_as_null_not_empty_list(self, java_requirement):
        """
        Null and [] mean different things to the backend.

        [] reads as "no authorization permitted", which would exclude every
        candidate. Null reads as "unrestricted", which is the truth when the JD
        said nothing.
        """
        java_requirement.work_authorizations = []
        java_requirement.tax_terms = []
        result = requirement_to_parse_result(java_requirement)

        assert result.work_authorizations is None
        assert result.tax_terms is None
