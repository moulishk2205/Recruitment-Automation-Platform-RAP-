"""
CandidateMatchingService rationale.

The rationale is assembled from the calculator's own numbers. Location became
a scored component (15%) but the rationale still listed only four, so the
shown components no longer added up to the overall score and a recruiter could
not see why a distant candidate ranked lower.
"""

from __future__ import annotations

import re

from api.contracts import CandidateContext
from services.matching_service import CandidateMatchingService
from shared.matching_config import SCORE_WEIGHTS
from shared.schemas import RequirementSchema

COMPONENTS_RE = re.compile(
    r"Overall (\d+)/100 \(skills (\d+), experience (\d+), education (\d+), "
    r"certifications (\d+), location (\d+)\)\."
)


def austin_role() -> RequirementSchema:
    return RequirementSchema(
        job_title="Python Developer",
        location="Austin, TX",
        experience_min=3,
        mandatory_skills=["Python", "Django"],
    )


def candidate(location) -> CandidateContext:
    return CandidateContext(
        id="cand-1",
        full_name="Test Candidate",
        location=location,
        total_experience_years=5,
        skills=["Python", "Django"],
    )


def rationale(location) -> str:
    [match] = CandidateMatchingService().match_many(
        austin_role(), [candidate(location)], ["cand-1"]
    )
    return match.rationale


class TestRationale:
    def test_lists_the_location_score_and_its_reason(self):
        text = rationale("San Francisco, CA")

        assert "location 20)" in text
        assert (
            "Location: Located in San Francisco, CA; role is based in Austin, TX."
            in text
        )

    def test_shown_components_add_up_to_the_overall_score(self):
        for location in ("Austin, TX", "Dallas, TX", "San Francisco, CA", None):
            match = COMPONENTS_RE.search(rationale(location))
            assert match, location

            overall, skills, experience, education, certs, loc = map(
                int, match.groups()
            )
            weighted = (
                skills * SCORE_WEIGHTS.skills
                + experience * SCORE_WEIGHTS.experience
                + education * SCORE_WEIGHTS.education
                + certs * SCORE_WEIGHTS.certifications
                + loc * SCORE_WEIGHTS.location
            )
            # Each shown figure is rounded to a whole number.
            assert abs(weighted - overall) <= 1, location

    def test_unknown_location_is_explained_not_hidden(self):
        text = rationale(None)

        assert "location 50)" in text
        assert "Location: Location not stated; role is based in Austin, TX." in text
