"""
Candidate matching service.

Scores candidates against a requirement using ``MatchingCalculator`` — a pure
function with no LLM involvement. Identical input always produces an identical
score.

That determinism is a requirement, not a preference. A recruiter (or a
candidate) may ask why someone ranked where they did, and the answer has to be
reproducible and inspectable. A generated score cannot offer that.

Protected attributes (age, gender, race, religion, caste, ethnicity, disability,
marital status, sexual orientation) are never inputs to a score. The calculator
reads only skills, experience, education, certifications and location — the
candidate's stated location against the job's, plus their own answer on
relocation when a source reported one (see agents/matching_agent/location.py).
"""

from __future__ import annotations

from typing import List, Optional

from api.contracts import CandidateContext, CandidateMatchScore
from core.mapping import candidate_context_to_schema
from shared.logger import get_logger
from shared.schemas import RequirementSchema

logger = get_logger(__name__)


class CandidateMatchingService:
    """Deterministic candidate-to-requirement scoring."""

    def __init__(self, calculator: Optional[object] = None) -> None:
        if calculator is None:
            from agents.matching_agent.calculator import MatchingCalculator

            calculator = MatchingCalculator()
        self.calculator = calculator

    def match_many(
        self,
        requirement: RequirementSchema,
        candidates: List[CandidateContext],
        candidate_ids: List[str],
    ) -> List[CandidateMatchScore]:
        """
        Score every candidate and return results sorted by descending score.

        Candidate identity is resolved by the candidate's own ``id`` when
        present, falling back to positional alignment with ``candidate_ids``.
        A score attributed to the wrong person is worse than no score, so when
        neither is available the candidate is skipped and logged rather than
        given a synthesised id.
        """
        results: List[CandidateMatchScore] = []

        for index, candidate in enumerate(candidates):
            candidate_id = candidate.id or (
                candidate_ids[index] if index < len(candidate_ids) else None
            )

            if not candidate_id:
                logger.warning(
                    "Skipping candidate with no resolvable id",
                    extra={"position": index},
                )
                continue

            resume = candidate_context_to_schema(candidate)
            calculated = self.calculator.calculate(requirement, resume)

            results.append(
                CandidateMatchScore(
                    candidate_id=candidate_id,
                    score=round(float(calculated["overall_score"]), 2),
                    rationale=self._rationale(calculated),
                )
            )

        results.sort(key=lambda item: item.score, reverse=True)

        logger.info(
            "candidates matched",
            extra={"scored": len(results), "requested": len(candidates)},
        )
        return results

    @staticmethod
    def _rationale(calculated: dict) -> str:
        """
        Explain the score from the numbers that produced it.

        Assembled from the calculator's own output rather than generated, so the
        explanation cannot drift from the score it describes — the failure mode
        where a model narrates a strong match beside a low number.
        """
        matched = calculated.get("matched_skills") or []
        missing = calculated.get("missing_skills") or []

        parts = [
            f"Overall {calculated['overall_score']:.0f}/100 "
            f"(skills {calculated['skills_score']:.0f}, "
            f"experience {calculated['experience_score']:.0f}, "
            f"education {calculated['education_score']:.0f}, "
            f"certifications {calculated['certification_score']:.0f}, "
            f"location {calculated['location_score']:.0f})."
        ]

        location_note = calculated.get("location_note")
        if location_note:
            parts.append(f"Location: {location_note}")

        if matched:
            parts.append("Matched: " + ", ".join(matched[:8]) + ".")
        if missing:
            parts.append("Missing: " + ", ".join(missing[:8]) + ".")
        if not calculated.get("mandatory_skills_met", True):
            parts.append("Does not meet all mandatory skills.")

        parts.append(f"Recommendation: {calculated.get('recommendation', 'Review')}.")
        return " ".join(parts)
