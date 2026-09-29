"""
Pipeline Schema

Defines the public output models for the Recruitment
Automation Pipeline.
"""

from __future__ import annotations

from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel, Field

from shared.schemas import (
    RequirementSchema,
    ResumeSchema,
    ComplianceResultSchema,
    MatchResultSchema,
)

from agents.ranking_agent.models import RankingResult


# ==========================================================
# Processing Summary
# ==========================================================

class ProcessingSummary(BaseModel):
    """
    Summary of the pipeline execution.
    """

    total_resumes: int

    compliant_candidates: int

    rejected_candidates: int

    matched_candidates: int

    ranked_candidates: int

    processing_time_seconds: float


# ==========================================================
# Pipeline Metadata
# ==========================================================

class PipelineMetadata(BaseModel):
    """
    Metadata generated during execution.
    """

    pipeline_version: str = "1.0.0"

    execution_id: str

    generated_at: datetime = Field(
        default_factory=datetime.utcnow
    )

    llm_provider: str = "Gemini"


# ==========================================================
# Pipeline Result
# ==========================================================

class PipelineResult(BaseModel):
    """
    Final output returned by the Recruitment Pipeline.
    """

    requirement: RequirementSchema

    resumes: List[ResumeSchema]

    compliance_results: List[
        ComplianceResultSchema
    ] = Field(default_factory=list)

    matching_results: List[
        MatchResultSchema
    ] = Field(default_factory=list)

    ranking_result: Optional[
        RankingResult
    ] = None

    summary: ProcessingSummary

    metadata: PipelineMetadata