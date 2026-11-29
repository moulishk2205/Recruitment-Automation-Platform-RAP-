"""
Legacy ``RecruitmentPipeline`` regression tests.

``orchestrator/pipeline.py`` is the original synchronous pipeline. It differs
from ``RecruitmentOrchestrator`` in that it also performs requirement and resume
*parsing* (both LLM-backed), whereas the orchestrator takes an already-parsed
requirement and sources candidates instead.

It is retained because that parse-first flow is still the one ``main.py``
demonstrates. It is covered here because it was, until Phase 1, **completely
non-functional** — three defects in the compliance rules meant
``RecruitmentPipeline.run()`` raised on every input and had never once executed
end to end. These tests pin that it works and keep it that way.
"""

from __future__ import annotations

import json

import pytest

from orchestrator.pipeline import RecruitmentPipeline
from orchestrator.workflow import PIPELINE_WORKFLOW, PipelineStage
from tests.conftest import FakeLLM


@pytest.fixture()
def pipeline(requirement_llm_json, resume_llm_json) -> RecruitmentPipeline:
    """
    A pipeline whose LLM-backed stages are scripted.

    Constructed without ``__init__`` so no live client is ever built: the
    requirement, resume and matching agents each get a fake.
    """
    from agents.compliance_agent.service import ComplianceService
    from agents.matching_agent.calculator import MatchingCalculator
    from agents.matching_agent.parser import MatchingParser
    from agents.matching_agent.service import MatchingService
    from agents.ranking_agent.service import RankingService
    from shared.logger import get_logger
    from tests.conftest import make_requirement_service, make_resume_service

    instance = RecruitmentPipeline.__new__(RecruitmentPipeline)

    instance.requirement_service = make_requirement_service(
        requirement_llm_json
    ).service
    instance.resume_service = make_resume_service(resume_llm_json).service
    instance.compliance_service = ComplianceService()

    matching = MatchingService.__new__(MatchingService)
    matching.logger = get_logger("test.matching")
    matching.calculator = MatchingCalculator()
    matching.parser = MatchingParser()

    class DirectAgent:
        """Returns the calculator's own numbers, bypassing the LLM summary."""

        @staticmethod
        def run(calculated):
            return json.dumps({"summary": "Deterministic match."})

    matching.agent = DirectAgent()
    instance.matching_service = matching

    instance.ranking_service = RankingService()
    instance.current_stage = PipelineStage.INITIALIZED

    return instance


class TestPipelineExecutes:
    def test_runs_end_to_end(self, pipeline):
        """
        Regression: this raised on every input before Phase 1.

        ConfidenceReport validation, EducationRule.failure(issues=...) and
        string notice-period comparison each broke it independently.
        """
        result = pipeline.run(
            job_description="Java Developer in Chennai, 3-6 years.",
            resume_texts=["A sufficiently long resume body for the parser."],
        )

        assert result.requirement.job_title == "Java Developer"
        assert len(result.resumes) == 1
        assert len(result.compliance_results) == 1
        assert len(result.matching_results) == 1
        assert result.ranking_result is not None

    def test_reaches_completed_stage(self, pipeline):
        pipeline.run(
            job_description="Java Developer",
            resume_texts=["A sufficiently long resume body for the parser."],
        )
        assert pipeline.current_stage == PipelineStage.COMPLETED

    def test_summary_counts_are_consistent(self, pipeline):
        result = pipeline.run(
            job_description="Java Developer",
            resume_texts=["A sufficiently long resume body for the parser."],
        )
        summary = result.summary

        assert summary.total_resumes == 1
        assert summary.compliant_candidates + summary.rejected_candidates == 1
        assert summary.ranked_candidates == 1
        assert summary.processing_time_seconds >= 0

    def test_metadata_has_execution_id(self, pipeline):
        result = pipeline.run(
            job_description="Java Developer",
            resume_texts=["A sufficiently long resume body for the parser."],
        )
        assert result.metadata.execution_id

    def test_handles_multiple_resumes(self, pipeline, resume_llm_json):
        """Each resume needs its own scripted response."""
        from tests.conftest import make_resume_service

        # Re-script the resume agent with two responses.
        service = make_resume_service(resume_llm_json).service
        service.agent.llm = FakeLLM([resume_llm_json, resume_llm_json])
        pipeline.resume_service = service

        result = pipeline.run(
            job_description="Java Developer",
            resume_texts=[
                "First resume body, long enough to parse.",
                "Second resume body, long enough to parse.",
            ],
        )

        assert len(result.resumes) == 2
        assert len(result.ranking_result.ranked_candidates) == 2

    def test_ranking_is_ordered(self, pipeline, resume_llm_json):
        from tests.conftest import make_resume_service

        weak = json.dumps(
            {
                "full_name": "Weak Candidate",
                "email": "weak@example.com",
                "total_experience": 1,
                "skills": ["Python"],
                "education": ["B.Sc"],
            }
        )

        service = make_resume_service(resume_llm_json).service
        service.agent.llm = FakeLLM([resume_llm_json, weak])
        pipeline.resume_service = service

        result = pipeline.run(
            job_description="Java Developer",
            resume_texts=["Strong resume body here.", "Weak resume body here."],
        )

        scores = [c.score.final_score for c in result.ranking_result.ranked_candidates]
        assert scores == sorted(scores, reverse=True)


class TestWorkflowDefinition:
    def test_stage_order(self):
        assert PIPELINE_WORKFLOW == [
            PipelineStage.REQUIREMENT_PARSING,
            PipelineStage.RESUME_PARSING,
            PipelineStage.COMPLIANCE_CHECK,
            PipelineStage.MATCHING,
            PipelineStage.RANKING,
            PipelineStage.COMPLETED,
        ]

    def test_stages_are_string_valued(self):
        assert PipelineStage.RANKING.value == "Ranking"
