from __future__ import annotations

import time
import uuid
from typing import List

from agents.requirement_agent.service import RequirementService
from agents.resume_agent.service import ResumeService
from agents.compliance_agent.service import ComplianceService
from agents.matching_agent.service import MatchingService
from agents.ranking_agent.service import RankingService

from orchestrator.workflow import (
    PIPELINE_WORKFLOW,
    PipelineStage,
)

from shared.logger import get_logger

from shared.pipeline_schema import (
    PipelineMetadata,
    PipelineResult,
    ProcessingSummary,
)

from shared.schemas import (
    ComplianceResultSchema,
    MatchResultSchema,
    RequirementSchema,
    ResumeSchema,
)


logger = get_logger(__name__)


class RecruitmentPipeline:
    """
    Enterprise Recruitment Automation Pipeline.

    Execution Flow

        Requirement Extraction
                │
                ▼
        Resume Extraction
                │
                ▼
        Compliance Evaluation
                │
                ▼
        Candidate Matching
                │
                ▼
        Candidate Ranking
                │
                ▼
        Final Pipeline Result
    """

    def __init__(self) -> None:

        self.requirement_service = RequirementService()

        self.resume_service = ResumeService()

        self.compliance_service = ComplianceService()

        self.matching_service = MatchingService()

        self.ranking_service = RankingService()

        self.current_stage = PipelineStage.INITIALIZED

    def run(
        self,
        job_description: str,
        resume_texts: List[str],
    ) -> PipelineResult:
        """
        Execute the complete Recruitment Automation Pipeline.

        Parameters
        ----------
        job_description : str

        resume_texts : List[str]

        Returns
        -------
        PipelineResult
        """

        start_time = time.perf_counter()

        logger.info("Recruitment Pipeline Started")

        requirement = self._extract_requirement(
            job_description
        )

        resumes = self._extract_resumes(
            resume_texts
        )

        compliance_results = self._evaluate_compliance(
            requirement,
            resumes,
        )

        matching_results = self._match_candidates(
            requirement,
            resumes,
        )
        ranking_result = self._rank_candidates(
            resumes,
            compliance_results,
            matching_results,
        )

        processing_time = round(
            time.perf_counter() - start_time,
            2,
        )

        summary = self._build_summary(
            resumes=resumes,
            compliance_results=compliance_results,
            matching_results=matching_results,
            processing_time=processing_time,
        )

        metadata = PipelineMetadata(
            execution_id=str(uuid.uuid4()),
        )

        logger.info("Recruitment Pipeline Completed")

        return PipelineResult(
            requirement=requirement,
            resumes=resumes,
            compliance_results=compliance_results,
            matching_results=matching_results,
            ranking_result=ranking_result,
            summary=summary,
            metadata=metadata,
        )

    # =====================================================
    # Requirement Stage
    # =====================================================

    def _extract_requirement(
        self,
        job_description: str,
    ) -> RequirementSchema:

        self.current_stage = (
            PipelineStage.REQUIREMENT_PARSING
        )

        logger.info(
            "Stage : Requirement Parsing"
        )

        return self.requirement_service.extract_requirement(
            job_description
        )

    # =====================================================
    # Resume Stage
    # =====================================================

    def _extract_resumes(
        self,
        resume_texts: List[str],
    ) -> List[ResumeSchema]:

        self.current_stage = (
            PipelineStage.RESUME_PARSING
        )

        logger.info(
            "Stage : Resume Parsing"
        )

        resumes: List[ResumeSchema] = []

        for resume_text in resume_texts:

            resume = (
                self.resume_service.extract_resume(
                    resume_text
                )
            )

            resumes.append(resume)

        return resumes

    # =====================================================
    # Compliance Stage
    # =====================================================

    def _evaluate_compliance(
        self,
        requirement: RequirementSchema,
        resumes: List[ResumeSchema],
    ) -> List[ComplianceResultSchema]:

        self.current_stage = (
            PipelineStage.COMPLIANCE_CHECK
        )

        logger.info(
            "Stage : Compliance Check"
        )

        results: List[
            ComplianceResultSchema
        ] = []

        for resume in resumes:

            result = (
                self.compliance_service.evaluate(
                    requirement,
                    resume,
                )
            )

            results.append(result)

        return results
        # =====================================================
    # Matching Stage
    # =====================================================

    def _match_candidates(
        self,
        requirement: RequirementSchema,
        resumes: List[ResumeSchema],
    ) -> List[MatchResultSchema]:

        self.current_stage = (
            PipelineStage.MATCHING
        )

        logger.info(
            "Stage : Matching"
        )

        results: List[
            MatchResultSchema
        ] = []

        for resume in resumes:

            result = self.matching_service.match(
                requirement,
                resume,
            )

            results.append(result)

        return results

    # =====================================================
    # Ranking Stage
    # =====================================================

    def _rank_candidates(
        self,
        resumes: List[ResumeSchema],
        compliance_results: List[ComplianceResultSchema],
        matching_results: List[MatchResultSchema],
    ):

        self.current_stage = (
            PipelineStage.RANKING
        )

        logger.info(
            "Stage : Ranking"
        )

        ranking_result = (
            self.ranking_service.rank_candidates(
                resumes=resumes,
                compliance_results=compliance_results,
                matching_results=matching_results,
            )
        )

        self.current_stage = (
            PipelineStage.COMPLETED
        )

        return ranking_result

    # =====================================================
    # Summary
    # =====================================================

    def _build_summary(
        self,
        resumes: List[ResumeSchema],
        compliance_results: List[ComplianceResultSchema],
        matching_results: List[MatchResultSchema],
        processing_time: float,
    ) -> ProcessingSummary:

        compliant_candidates = sum(
            1
            for result in compliance_results
            if result.passed
        )

        rejected_candidates = (
            len(compliance_results)
            - compliant_candidates
        )

        matched_candidates = sum(
            1
            for result in matching_results
            if result.recommendation in (
                "Strong Hire",
                "Interview",
            )
        )

        return ProcessingSummary(
            total_resumes=len(resumes),
            compliant_candidates=compliant_candidates,
            rejected_candidates=rejected_candidates,
            matched_candidates=matched_candidates,
            ranked_candidates=len(resumes),
            processing_time_seconds=processing_time,
        )