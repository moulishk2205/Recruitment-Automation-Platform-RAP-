"""
Location-aware matching.

Most US IT staffing roles are on-site or hybrid, so the match score has to
know where the candidate is: before this, a San Francisco candidate scored the
same as an Austin one for an Austin, TX role. Location fit is deterministic
(no LLM), and a missing candidate location is neutral, never a mismatch.
"""

from __future__ import annotations

import json

import pytest

from agents.matching_agent.calculator import MatchingCalculator
from agents.matching_agent.location import (
    CANDIDATE_LOCATION_UNKNOWN,
    ELSEWHERE,
    IN_JOB_AREA,
    NO_JOB_LOCATION,
    REMOTE_ROLE,
    SAME_CITY,
    SAME_STATE,
    WILLING_TO_RELOCATE,
    calculate_location_fit,
    parse_location,
)
from core.ingestion import _relocation_answer, to_resume_schema
from providers.base import SourcedCandidate
from shared.matching_config import LOCATION_FIT, SCORE_WEIGHTS
from shared.schemas import (
    PIPELINE_ONLY_RESUME_FIELDS,
    MatchResultSchema,
    RequirementSchema,
    ResumeSchema,
)


def job(location="Austin, TX", work_mode=None, **overrides) -> RequirementSchema:
    return RequirementSchema(
        job_title="Python Developer",
        location=location,
        work_mode=work_mode,
        experience_min=3,
        mandatory_skills=["Python", "Django"],
        **overrides,
    )


def candidate(location=None, willing_to_relocate=None) -> ResumeSchema:
    return ResumeSchema(
        full_name="Test Candidate",
        location=location,
        willing_to_relocate=willing_to_relocate,
        total_experience=5,
        skills=["Python", "Django"],
    )


def fit(job_location, candidate_location, work_mode=None, willing_to_relocate=None):
    return calculate_location_fit(
        job(job_location, work_mode),
        candidate(candidate_location, willing_to_relocate),
    )


# =============================================================================
# Location fit
# =============================================================================


class TestLocationFit:
    @pytest.mark.parametrize(
        "candidate_location",
        [
            "Austin, TX",
            "Austin, Texas",
            "austin, tx",
            "AUSTIN, TX",
            "Austin TX 78701",
            "Austin, Texas, United States",
            "Greater Austin Area",
            "Round Rock, TX (Austin area)",
        ],
    )
    def test_same_city_however_written(self, candidate_location):
        result = fit("Austin, TX", candidate_location)

        assert result.reason == SAME_CITY
        assert result.score == LOCATION_FIT.same_city == 1.0

    def test_state_name_and_code_are_the_same_state(self):
        assert fit("Austin, Texas", "Dallas, TX").reason == SAME_STATE
        assert fit("Austin, TX", "Houston, Texas").reason == SAME_STATE
        assert fit("Austin, TX", "Dallas, TX").score == 0.7

    def test_other_state_is_elsewhere(self):
        result = fit("Austin, TX", "San Francisco, CA")

        assert result.reason == ELSEWHERE
        assert result.score == 0.2

    def test_other_country_is_elsewhere(self):
        assert fit("Austin, TX", "Berlin, Germany").reason == ELSEWHERE

    def test_same_city_name_in_another_state_or_country_is_not_the_same_city(self):
        assert fit("Paris, TX", "Paris, France").reason == ELSEWHERE
        assert fit("Portland, OR", "Portland, ME").reason == ELSEWHERE

    def test_city_aliases(self):
        assert fit("New York, NY", "NYC").reason == SAME_CITY
        assert fit("New York, NY", "Brooklyn, NY").reason == SAME_CITY
        assert fit("San Francisco, CA", "SF Bay Area").reason == SAME_CITY
        # Buffalo is in New York State, not New York City.
        assert fit("New York, NY", "Buffalo, New York").reason == SAME_STATE

    def test_willing_to_relocate(self):
        result = fit("Austin, TX", "San Francisco, CA", willing_to_relocate=True)

        assert result.reason == WILLING_TO_RELOCATE
        assert result.score == 0.6
        assert "willing to relocate" in result.note

    def test_relocation_never_lowers_a_better_fit(self):
        assert (
            fit("Austin, TX", "Dallas, TX", willing_to_relocate=True).reason
            == SAME_STATE
        )
        assert (
            fit("Austin, TX", "Austin, TX", willing_to_relocate=True).reason
            == SAME_CITY
        )

    def test_unwilling_to_relocate_is_just_elsewhere(self):
        assert (
            fit("Austin, TX", "San Francisco, CA", willing_to_relocate=False).score
            == fit("Austin, TX", "San Francisco, CA").score
        )

    @pytest.mark.parametrize("candidate_location", [None, "", "Remote", "N/A", "USA"])
    def test_unknown_candidate_location_is_neutral(self, candidate_location):
        result = fit("Austin, TX", candidate_location)

        assert result.reason == CANDIDATE_LOCATION_UNKNOWN
        assert result.score == 0.5
        # Missing data is never scored as if it were a mismatch.
        assert result.score > fit("Austin, TX", "San Francisco, CA").score

    def test_unknown_location_but_willing_to_relocate(self):
        assert fit("Austin, TX", None, willing_to_relocate=True).score == 0.6

    @pytest.mark.parametrize(
        "work_mode, job_location",
        [
            ("Remote", "Austin, TX"),
            ("Fully remote", None),
            (None, "Remote"),
            (None, "Remote (US)"),
            (None, "Austin, TX or Remote"),
        ],
    )
    def test_remote_role_fits_everyone(self, work_mode, job_location):
        for where in ("San Francisco, CA", "Berlin, Germany", None):
            result = fit(job_location, where, work_mode=work_mode)
            assert result.reason == REMOTE_ROLE
            assert result.score == 1.0

    @pytest.mark.parametrize("work_mode", ["Hybrid", "Onsite", "On-site"])
    def test_hybrid_and_onsite_are_location_bound(self, work_mode):
        assert fit("Austin, TX", "San Francisco, CA", work_mode).reason == ELSEWHERE
        assert fit("Austin, TX", "Austin, TX", work_mode).reason == SAME_CITY

    def test_hybrid_mentioning_remote_days_is_still_location_bound(self):
        result = fit("Austin, TX", "San Francisco, CA", "Hybrid (2 days remote)")
        assert result.reason == ELSEWHERE

    def test_explicit_work_mode_overrides_a_remote_word_in_the_location(self):
        assert (
            fit("Austin, TX (Remote)", "San Francisco, CA", "Onsite").reason
            == ELSEWHERE
        )

    def test_no_job_location_fits_everyone(self):
        result = fit(None, "San Francisco, CA")

        assert result.reason == NO_JOB_LOCATION
        assert result.score == 1.0

    def test_job_naming_only_a_state_or_country(self):
        assert fit("Texas", "Dallas, TX").reason == IN_JOB_AREA
        assert fit("Texas", "Dallas, TX").score == 1.0
        assert fit("Texas", "Denver, CO").reason == ELSEWHERE
        assert fit("United States", "Denver, CO").reason == IN_JOB_AREA

    def test_any_of_several_listed_places_counts(self):
        assert fit("Dallas, TX / Austin, TX", "Austin, Texas").reason == SAME_CITY
        assert fit("Austin, TX", "Seattle, WA / Austin, TX").reason == SAME_CITY

    def test_notes_quote_the_locations_as_given(self):
        result = fit("Austin, TX", "San Francisco, CA", "Onsite")
        assert result.note == (
            "Located in San Francisco, CA; role is on-site in Austin, TX."
        )

        result = fit("Austin, TX", "Austin, Texas", "Hybrid")
        assert result.note == "Located in Austin, Texas; role is hybrid in Austin, TX."


class TestParseLocation:
    def test_parenthesised_area_names_a_second_place(self):
        places = parse_location("Round Rock, TX (Austin area)").places

        assert {city for place in places for city in place.cities} == {
            "round rock",
            "austin",
        }
        assert {place.state for place in places} == {"TX"}

    def test_timezone_overlap_notes_do_not_make_someone_us_based(self):
        (place,) = parse_location(
            "Bengaluru, India (IST, happy to overlap US/EU hours)"
        ).places

        assert place.in_us is False

    @pytest.mark.parametrize(
        "text, state",
        [("Portland, OR", "OR"), ("Indianapolis, IN", "IN"), ("Tulsa, OK", "OK")],
    )
    def test_state_codes_that_are_also_words(self, text, state):
        (place,) = parse_location(text).places
        assert place.state == state

    def test_washington_dc_is_not_washington_state(self):
        (place,) = parse_location("Washington, DC").places
        assert place.state == "DC"
        assert parse_location("Washington").places[0].state == "WA"


# =============================================================================
# Match score
# =============================================================================


class TestMatchScore:
    def test_weights_sum_to_one(self):
        total = (
            SCORE_WEIGHTS.skills
            + SCORE_WEIGHTS.experience
            + SCORE_WEIGHTS.education
            + SCORE_WEIGHTS.certifications
            + SCORE_WEIGHTS.location
        )
        assert total == pytest.approx(1.0)

    def test_other_weights_keep_their_proportions(self):
        # Location's 0.15 was taken proportionally from the original
        # 0.50 / 0.25 / 0.15 / 0.10 split.
        assert SCORE_WEIGHTS.location == 0.15
        assert SCORE_WEIGHTS.skills == pytest.approx(0.50 * 0.85)
        assert SCORE_WEIGHTS.experience == pytest.approx(0.25 * 0.85)
        assert SCORE_WEIGHTS.education == pytest.approx(0.15 * 0.85)
        assert SCORE_WEIGHTS.certifications == pytest.approx(0.10 * 0.85)

    def test_local_candidate_outscores_an_otherwise_identical_distant_one(self):
        calculator = MatchingCalculator()
        requirement = job("Austin, TX", "Onsite")

        local = calculator.calculate(requirement, candidate("Austin, TX"))
        distant = calculator.calculate(requirement, candidate("San Francisco, CA"))

        assert local["overall_score"] == 100.0
        assert local["location_score"] == 100.0
        assert distant["location_score"] == 20.0
        # Everything else is equal, so the gap is exactly location's share.
        assert local["overall_score"] - distant["overall_score"] == pytest.approx(
            (100.0 - 20.0) * SCORE_WEIGHTS.location
        )
        assert distant["location_note"] == (
            "Located in San Francisco, CA; role is on-site in Austin, TX."
        )

    def test_remote_role_scores_identically_wherever_the_candidate_is(self):
        calculator = MatchingCalculator()
        requirement = job("Austin, TX", "Remote")

        scores = {
            calculator.calculate(requirement, candidate(where))["overall_score"]
            for where in ("Austin, TX", "San Francisco, CA", None)
        }
        assert scores == {100.0}

    def test_calculator_output_builds_a_match_result(self):
        calculated = MatchingCalculator().calculate(job(), candidate("Dallas, TX"))
        result = MatchResultSchema(summary="deterministic", **calculated)

        assert result.location_score == 70.0
        assert result.location_note.startswith("Located in Dallas, TX")


# =============================================================================
# Relocation answer (pipeline-only)
# =============================================================================


class TestRelocationAnswer:
    @pytest.mark.parametrize(
        "answer, expected",
        [
            ("Yes", True),
            ("yes", True),
            ("YES", True),
            ("Yes (US only)", True),
            ("Yes, anywhere in the US", True),
            ("Open", True),
            ("Open to relocation", True),
            ("No", False),
            ("No.", False),
            ("No (remote only)", False),
            ("Not at the moment", False),
            ("Maybe", None),
            ("Depends", None),
            ("Open to discussion", None),
            ("N/A", None),
            ("None", None),
            ("", None),
            (None, None),
        ],
    )
    def test_reads_only_a_clear_yes_or_no(self, answer, expected):
        assert _relocation_answer(answer) is expected

    def test_projected_from_the_source_metadata(self):
        record = SourcedCandidate(
            source="HACKER_NEWS",
            source_candidate_id="41000001",
            profile_url="https://news.ycombinator.com/item?id=41000001",
            source_metadata={"handle": "jdoe-example", "relocate": "Yes (US only)"},
            email="jdoe@example.com",
            location="San Francisco, CA",
            skills=["Python"],
        )

        assert to_resume_schema(record).willing_to_relocate is True

    def test_absent_answer_stays_unknown(self):
        record = SourcedCandidate(
            source="GITHUB",
            source_candidate_id="jdoe-example",
            profile_url="https://github.com/jdoe-example",
            email="jdoe@example.com",
            skills=["Python"],
        )

        assert to_resume_schema(record).willing_to_relocate is None

    def test_llm_cannot_claim_a_relocation_answer(self):
        from agents.resume_agent.parser import ResumeParser
        from prompts.resume_prompt import RESUME_PROMPT

        assert "willing_to_relocate" in PIPELINE_ONLY_RESUME_FIELDS
        assert "willing_to_relocate" not in RESUME_PROMPT

        parsed = ResumeParser.parse(
            json.dumps({"full_name": "Jane Example", "willing_to_relocate": True})
        )
        assert parsed.willing_to_relocate is None
