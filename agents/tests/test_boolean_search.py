"""
Boolean search generation tests.

The query drives which candidates are ever seen, so the properties that matter
are structural: mandatory skills must be ANDed (a candidate needs all of them),
preferred skills ORed (any is a bonus), and the output must be reproducible.
"""

from __future__ import annotations

from core.boolean_search import build_boolean_query, build_title_group
from shared.schemas import RequirementSchema


class TestStructure:
    def test_mandatory_skills_are_anded(self, java_requirement):
        query = build_boolean_query(java_requirement)
        assert "Java" in query
        assert '"Spring Boot"' in query
        assert query.count(" AND ") >= 3

    def test_preferred_skills_form_a_single_or_group(self):
        requirement = RequirementSchema(
            job_title="Developer",
            mandatory_skills=["Java"],
            preferred_skills=["AWS", "Azure"],
        )
        query = build_boolean_query(requirement)
        assert " OR " in query

    def test_multiword_terms_are_quoted(self, java_requirement):
        """Unquoted phrases match each word separately and ruin precision."""
        assert '"Spring Boot"' in build_boolean_query(java_requirement)

    def test_exclusions_are_appended(self, java_requirement):
        assert "NOT" in build_boolean_query(java_requirement)

    def test_work_authorization_is_included(self, java_requirement):
        query = build_boolean_query(java_requirement)
        assert "Us Citizen" in query or "US_CITIZEN" in query


class TestSynonyms:
    def test_known_skill_expands(self):
        requirement = RequirementSchema(
            job_title="Frontend Developer", mandatory_skills=["React"]
        )
        query = build_boolean_query(requirement)
        assert "reactjs" in query.lower()

    def test_java_does_not_expand_to_javascript(self):
        """
        The classic false positive. Expanding Java to JavaScript would flood a
        Java requirement with front-end candidates.
        """
        requirement = RequirementSchema(
            job_title="Backend Developer", mandatory_skills=["Java"]
        )
        query = build_boolean_query(requirement)
        assert "javascript" not in query.lower()

    def test_unknown_skill_passes_through_unchanged(self):
        requirement = RequirementSchema(
            job_title="Developer", mandatory_skills=["Cobol"]
        )
        assert "Cobol" in build_boolean_query(requirement)


class TestTitleVariants:
    def test_developer_widens_to_engineer(self):
        group = build_title_group("Java Developer")
        assert "engineer" in group.lower()

    def test_empty_title_yields_empty_group(self):
        assert build_title_group("") == ""
        assert build_title_group(None) == ""


class TestEdgeCases:
    def test_empty_requirement_yields_empty_query(self):
        """
        Nothing to search on must yield "", not a wildcard.

        A wildcard would return the entire job board and read to the caller as a
        successful, well-targeted search.
        """
        assert build_boolean_query(RequirementSchema()) == ""

    def test_title_only_still_produces_a_query(self):
        query = build_boolean_query(RequirementSchema(job_title="Data Scientist"))
        assert "Data Scientist" in query

    def test_is_deterministic(self, java_requirement):
        assert build_boolean_query(java_requirement) == build_boolean_query(
            java_requirement
        )

    def test_blank_skills_are_ignored(self):
        requirement = RequirementSchema(
            job_title="Dev", mandatory_skills=["Java", "", "   "]
        )
        query = build_boolean_query(requirement)
        assert "AND  AND" not in query
