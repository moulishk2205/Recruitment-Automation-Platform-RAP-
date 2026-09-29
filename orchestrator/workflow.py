"""
Recruitment Pipeline Workflow

Defines the execution order of the AI Recruitment
Automation Pipeline.

This module contains no business logic.
It only defines the sequence of execution.
"""

from __future__ import annotations

from enum import Enum


class PipelineStage(str, Enum):
    """
    Represents the execution stages of the
    Recruitment Automation Pipeline.
    """

    INITIALIZED = "Initialized"

    REQUIREMENT_PARSING = "Requirement Parsing"

    RESUME_PARSING = "Resume Parsing"

    COMPLIANCE_CHECK = "Compliance Check"

    MATCHING = "Matching"

    RANKING = "Ranking"

    COMPLETED = "Completed"


PIPELINE_WORKFLOW = [
    PipelineStage.REQUIREMENT_PARSING,
    PipelineStage.RESUME_PARSING,
    PipelineStage.COMPLIANCE_CHECK,
    PipelineStage.MATCHING,
    PipelineStage.RANKING,
    PipelineStage.COMPLETED,
]