"""
Pydantic models for the Ranking Agent.

These models represent ranked candidates and the final
ranking results produced by the Ranking Agent.

The Ranking Agent composes existing shared schemas
instead of duplicating them.
"""

from __future__ import annotations

from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel, Field

from shared.schemas import (
    ComplianceResultSchema,
    MatchResultSchema,
    ResumeSchema,
)


# ==========================================================
# Ranking Score
# ==========================================================

class RankingScore(BaseModel):
    """
    Deterministic scores used for ranking.
    """

    compliance_score: float
    matching_score: float
    final_score: float


# ==========================================================
# Ranked Candidate
# ==========================================================

class RankedCandidate(BaseModel):
    """
    Represents a ranked candidate.
    """

    rank: int

    resume: ResumeSchema

    compliance: ComplianceResultSchema

    matching: MatchResultSchema

    score: RankingScore

    summary: Optional[str] = None

    strengths: List[str] = Field(default_factory=list)

    weaknesses: List[str] = Field(default_factory=list)


# ==========================================================
# Ranking Statistics
# ==========================================================

class RankingStatistics(BaseModel):
    """
    Aggregate statistics for the ranking process.
    """

    average_compliance_score: float

    average_matching_score: float

    average_final_score: float

    highest_final_score: float

    lowest_final_score: float

    recommended_candidates: int


# ==========================================================
# Ranking Result
# ==========================================================

class RankingResult(BaseModel):
    """
    Final output returned by the Ranking Agent.
    """

    total_candidates: int

    statistics: RankingStatistics

    ranked_candidates: List[RankedCandidate]

    generated_at: datetime = Field(default_factory=datetime.utcnow)