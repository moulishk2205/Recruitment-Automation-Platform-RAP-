"""
Ranking Engine

Assigns ranking positions to an already ordered list
of candidates.
"""

from __future__ import annotations

from typing import List

from .models import RankedCandidate


class RankingEngine:
    """
    Responsible only for assigning ranking positions.

    Candidate ordering must already be determined
    before reaching this class.
    """

    def assign_ranks(
        self,
        candidates: List[RankedCandidate],
    ) -> List[RankedCandidate]:
        """
        Assign rank numbers.

        Parameters
        ----------
        candidates : List[RankedCandidate]
            Candidates already sorted.

        Returns
        -------
        List[RankedCandidate]
            Ranked candidates.
        """

        for index, candidate in enumerate(candidates, start=1):
            candidate.rank = index

        return candidates