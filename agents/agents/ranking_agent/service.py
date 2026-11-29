"""
Ranking Service

Coordinates the complete ranking workflow.

Workflow:

    Compliance + Matching
            │
            ▼
      Ranking Scorer
            │
            ▼
      Tie Breaker
            │
            ▼
      Ranking Engine
            │
            ▼
      Ranking Statistics
            │
            ▼
      Ranking Result
"""

from __future__ import annotations

from datetime import datetime
from typing import List

from shared.schemas import (
    ComplianceResultSchema,
    MatchResultSchema,
    ResumeSchema,
)

from .models import (
    RankedCandidate,
    RankingResult,
    RankingStatistics,
)
from .ranker import RankingEngine
from .scorer import RankingScorer
from .tie_breaker import TieBreaker


class RankingService:
    """
    Orchestrates the Ranking Agent pipeline.
    """

    def __init__(self) -> None:
        self.scorer = RankingScorer()
        self.tie_breaker = TieBreaker()
        self.ranker = RankingEngine()

    def rank_candidates(
        self,
        resumes: List[ResumeSchema],
        compliance_results: List[ComplianceResultSchema],
        matching_results: List[MatchResultSchema],
    ) -> RankingResult:
        """
        Rank all candidates.

        Parameters
        ----------
        resumes : List[ResumeSchema]

        compliance_results : List[ComplianceResultSchema]

        matching_results : List[MatchResultSchema]

        Returns
        -------
        RankingResult
        """

        if not (
            len(resumes)
            == len(compliance_results)
            == len(matching_results)
        ):
            raise ValueError(
                "Resume, Compliance and Matching lists "
                "must have the same length."
            )

        ranked_candidates: List[RankedCandidate] = []

        for resume, compliance, matching in zip(
            resumes,
            compliance_results,
            matching_results,
        ):

            score = self.scorer.calculate(
                compliance=compliance,
                matching=matching,
            )

            ranked_candidates.append(
                RankedCandidate(
                    rank=0,
                    resume=resume,
                    compliance=compliance,
                    matching=matching,
                    score=score,
                )
            )

        ordered_candidates = self.tie_breaker.resolve(
            ranked_candidates
        )

        ranked_candidates = self.ranker.assign_ranks(
            ordered_candidates
        )

        statistics = self._build_statistics(
            ranked_candidates
        )

        return RankingResult(
            total_candidates=len(ranked_candidates),
            statistics=statistics,
            ranked_candidates=ranked_candidates,
            generated_at=datetime.utcnow(),
        )

    def _build_statistics(
        self,
        ranked_candidates: List[RankedCandidate],
    ) -> RankingStatistics:
        """
        Generate aggregate ranking statistics.
        """

        if not ranked_candidates:
            return RankingStatistics(
                average_compliance_score=0.0,
                average_matching_score=0.0,
                average_final_score=0.0,
                highest_final_score=0.0,
                lowest_final_score=0.0,
                recommended_candidates=0,
            )

        compliance_scores = [
            candidate.score.compliance_score
            for candidate in ranked_candidates
        ]

        matching_scores = [
            candidate.score.matching_score
            for candidate in ranked_candidates
        ]

        final_scores = [
            candidate.score.final_score
            for candidate in ranked_candidates
        ]

        recommended_candidates = sum(
            1
            for candidate in ranked_candidates
            if candidate.matching.recommendation
            in ("Strong Hire", "Interview")
        )

        return RankingStatistics(
            average_compliance_score=round(
                sum(compliance_scores) / len(compliance_scores),
                2,
            ),
            average_matching_score=round(
                sum(matching_scores) / len(matching_scores),
                2,
            ),
            average_final_score=round(
                sum(final_scores) / len(final_scores),
                2,
            ),
            highest_final_score=round(
                max(final_scores),
                2,
            ),
            lowest_final_score=round(
                min(final_scores),
                2,
            ),
            recommended_candidates=recommended_candidates,
        )