"""
Ranking Tie Breaker

Resolves ties between candidates that have identical
final ranking scores.
"""

from __future__ import annotations

from typing import List

from .models import RankedCandidate


class TieBreaker:
    """
    Resolves ties using deterministic business rules.

    Tie-breaking priority:

    1. Higher Matching Score
    2. Higher Compliance Score
    3. Mandatory Skills Met
    4. Alphabetical Candidate Name
    """

    def resolve(
        self,
        candidates: List[RankedCandidate],
    ) -> List[RankedCandidate]:
        """
        Resolve ranking ties.

        Parameters
        ----------
        candidates : List[RankedCandidate]
            Ranked candidates.

        Returns
        -------
        List[RankedCandidate]
            Candidates after deterministic tie-breaking.
        """

        return sorted(
            candidates,
            key=lambda candidate: (
                candidate.score.final_score,
                candidate.score.matching_score,
                candidate.score.compliance_score,
                candidate.matching.mandatory_skills_met,
                (
                    candidate.resume.full_name.lower()
                    if candidate.resume.full_name
                    else ""
                ),
            ),
            reverse=True,
        )