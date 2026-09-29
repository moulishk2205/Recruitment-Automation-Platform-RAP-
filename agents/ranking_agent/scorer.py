"""
Ranking Scorer

Computes the deterministic ranking score by combining
Compliance Agent and Matching Agent results.
"""

from __future__ import annotations

from shared.schemas import (
    ComplianceResultSchema,
    MatchResultSchema,
)

from .models import RankingScore


class RankingScorer:
    """
    Computes the final ranking score for a candidate.

    The score is calculated using configurable weights:

        Final Score =
            (Compliance Score × Compliance Weight)
            +
            (Matching Score × Matching Weight)
    """

    COMPLIANCE_WEIGHT = 0.40
    MATCHING_WEIGHT = 0.60

    def calculate(
        self,
        compliance: ComplianceResultSchema,
        matching: MatchResultSchema,
    ) -> RankingScore:
        """
        Calculate the final deterministic ranking score.

        Parameters
        ----------
        compliance : ComplianceResultSchema
            Compliance Agent output.

        matching : MatchResultSchema
            Matching Agent output.

        Returns
        -------
        RankingScore
            Deterministic ranking score.
        """

        compliance_score = compliance.overall_score
        matching_score = matching.overall_score

        final_score = (
            compliance_score * self.COMPLIANCE_WEIGHT
            + matching_score * self.MATCHING_WEIGHT
        )

        return RankingScore(
            compliance_score=round(compliance_score, 2),
            matching_score=round(matching_score, 2),
            final_score=round(final_score, 2),
        )