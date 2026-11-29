"""
Recruitment orchestrator — the real multi-agent pipeline.

    Requirement Agent
          |  RequirementSchema
          v
    Sourcing Agent  --> ProviderRouter --> ingestion (normalise, dedupe)
          |  canonical candidates
          v
    Resume Agent (only where a resume needs parsing)
          |  ResumeSchema
          v
    Compliance Agent (advisory)
          |  ComplianceResultSchema
          v
    Matching Agent (deterministic)
          |  MatchResultSchema
          v
    Ranking Agent (deterministic)
          |
          v
    Recruiter-ready result

On "multi-agent"
----------------
Agents here are real stages that exchange **typed, structured outputs**: each
consumes the previous stage's Pydantic model and produces its own. Not a set of
classes that happen to exist, and not one large prompt wearing several hats.

**CrewAI is deliberately not used**, and this is a decision rather than an
omission. CrewAI's value is letting autonomous agents negotiate their own
control flow. RAP's pipeline is a fixed, auditable sequence in which four of the
six stages are deterministic and must stay reproducible — a recruiter has to be
able to explain why a candidate ranked where they did. Handing that control flow
to an LLM planner would add nondeterminism precisely where the system needs
none, and would make the same requirement yield different shortlists on
different runs. The backend's ``CrewAiClient`` port remains available if
autonomous planning is ever genuinely needed.

Failure isolation
-----------------
A stage failing for one candidate must not lose the run. Per-candidate errors
are captured and reported; the pipeline continues with the candidates that
succeeded.
"""

from __future__ import annotations

import time
from typing import Any, Dict, List, Optional, Sequence

from pydantic import BaseModel, Field

from agents.sourcing_agent.agent import SourcingAgent, SourcingOutcome
from core.ingestion import ingest, to_resume_schema
from core.search_strategy import build_search_strategy
from providers.base import ProviderSearchResult, SourcedCandidate
from shared.logger import get_logger
from shared.schemas import (
    ComplianceResultSchema,
    MatchResultSchema,
    RequirementSchema,
    ResumeSchema,
)

logger = get_logger(__name__)


class StageError(BaseModel):
    """A recoverable failure inside one stage."""

    stage: str
    subject: Optional[str] = None
    error_type: str
    message: str


class OrchestrationResult(BaseModel):
    """The full outcome of one recruitment run."""

    requirement: RequirementSchema
    requirement_id: Optional[str] = None

    sourcing: Optional[SourcingOutcome] = None
    candidates: List[ResumeSchema] = Field(default_factory=list)
    compliance: List[ComplianceResultSchema] = Field(default_factory=list)
    matches: List[MatchResultSchema] = Field(default_factory=list)
    ranking: Optional[Any] = None

    errors: List[StageError] = Field(default_factory=list)
    stages_completed: List[str] = Field(default_factory=list)
    duration_seconds: float = 0.0

    @property
    def succeeded(self) -> bool:
        return self.ranking is not None

    def summary(self) -> Dict[str, Any]:
        """Compact summary suitable for logs and API responses."""
        return {
            "requirementId": self.requirement_id,
            "candidates": len(self.candidates),
            "ranked": (
                len(self.ranking.ranked_candidates) if self.ranking else 0
            ),
            "stages": self.stages_completed,
            "errors": len(self.errors),
            "durationSeconds": round(self.duration_seconds, 2),
            "coverage": self.sourcing.coverage_note() if self.sourcing else None,
        }


class RecruitmentOrchestrator:
    """Coordinates the agents through one recruitment run."""

    def __init__(
        self,
        sourcing_agent: Optional[SourcingAgent] = None,
        compliance_service: Optional[Any] = None,
        matching_calculator: Optional[Any] = None,
        ranking_service: Optional[Any] = None,
    ) -> None:
        # All injectable so tests can run the full pipeline with no LLM and no
        # network, and so a stage can be swapped without touching this class.
        self._sourcing = sourcing_agent
        self._compliance = compliance_service
        self._matching = matching_calculator
        self._ranking = ranking_service

    # ------------------------------------------------------------------

    @property
    def sourcing(self) -> SourcingAgent:
        if self._sourcing is None:
            self._sourcing = SourcingAgent()
        return self._sourcing

    @property
    def compliance(self):
        if self._compliance is None:
            from agents.compliance_agent.service import ComplianceService

            self._compliance = ComplianceService()
        return self._compliance

    @property
    def matching(self):
        if self._matching is None:
            from agents.matching_agent.calculator import MatchingCalculator

            self._matching = MatchingCalculator()
        return self._matching

    @property
    def ranking(self):
        if self._ranking is None:
            from agents.ranking_agent.service import RankingService

            self._ranking = RankingService()
        return self._ranking

    # ------------------------------------------------------------------

    async def run(
        self,
        requirement: RequirementSchema,
        requirement_id: Optional[str] = None,
        max_results_per_provider: int = 50,
    ) -> OrchestrationResult:
        """
        Execute sourcing -> compliance -> matching -> ranking.

        The requirement is already parsed; the Requirement agent runs upstream
        (at the ``parse-requirement`` endpoint) because the backend owns that
        step independently.
        """
        started = time.perf_counter()

        result = OrchestrationResult(
            requirement=requirement, requirement_id=requirement_id
        )

        # -- Sourcing ---------------------------------------------------
        try:
            outcome = await self.sourcing.source(
                requirement,
                requirement_id=requirement_id,
                max_results_per_provider=max_results_per_provider,
            )
            result.sourcing = outcome
            result.stages_completed.append("sourcing")
        except Exception as exc:  # noqa: BLE001
            result.errors.append(
                StageError(
                    stage="sourcing",
                    error_type=type(exc).__name__,
                    message="Sourcing failed.",
                )
            )
            result.duration_seconds = time.perf_counter() - started
            return result

        return self._evaluate(requirement, outcome, result, started)

    async def evaluate_candidates(
        self,
        requirement: RequirementSchema,
        candidates: Sequence[SourcedCandidate],
        *,
        provider: str,
        requirement_id: Optional[str] = None,
    ) -> OrchestrationResult:
        """
        Score candidates the caller already holds, exactly like sourced ones.

        Used for pages a recruiter imports by URL: the candidates go through the
        same ingestion (validate, normalise, dedupe), compliance, matching and
        ranking as a sourcing run's, so an imported candidate's score means the
        same thing as a sourced one's. Only the provider search is skipped —
        the recruiter chose these people.
        """
        started = time.perf_counter()
        result = OrchestrationResult(
            requirement=requirement, requirement_id=requirement_id
        )

        provider_results = [
            ProviderSearchResult(
                provider=provider, succeeded=True, candidates=list(candidates)
            )
        ]
        outcome = SourcingOutcome(
            strategy=build_search_strategy(requirement, requirement_id=requirement_id),
            provider_results=provider_results,
            ingestion=ingest(provider_results),
        )
        result.sourcing = outcome
        result.stages_completed.append("import")

        return self._evaluate(requirement, outcome, result, started)

    # ------------------------------------------------------------------

    def _evaluate(
        self,
        requirement: RequirementSchema,
        outcome: SourcingOutcome,
        result: OrchestrationResult,
        started: float,
    ) -> OrchestrationResult:
        """Ingested candidates -> compliance -> matching -> ranking."""
        requirement_id = result.requirement_id

        # Map canonical candidates onto the schema the scorers consume. Every
        # merged source's provenance goes with it, through to the ranking.
        for entry in outcome.ingestion.candidates:
            try:
                result.candidates.append(
                    to_resume_schema(entry.candidate, sources=entry.sources)
                )
            except Exception as exc:  # noqa: BLE001
                result.errors.append(
                    StageError(
                        stage="ingestion",
                        subject=entry.candidate.source_candidate_id,
                        error_type=type(exc).__name__,
                        message="Could not map candidate to internal schema.",
                    )
                )

        if not result.candidates:
            # An empty pool is a legitimate outcome, not a failure. Ranking
            # nothing would be meaningless, so stop here and report honestly.
            logger.info(
                "orchestration finished with no candidates",
                extra={"requirement_id": requirement_id},
            )
            result.duration_seconds = time.perf_counter() - started
            return result

        # -- Compliance (advisory) --------------------------------------
        surviving: List[ResumeSchema] = []
        for candidate in result.candidates:
            try:
                result.compliance.append(
                    self.compliance.evaluate(requirement, candidate)
                )
                surviving.append(candidate)
            except Exception as exc:  # noqa: BLE001
                result.errors.append(
                    StageError(
                        stage="compliance",
                        subject=candidate.full_name,
                        error_type=type(exc).__name__,
                        message="Compliance evaluation failed for this candidate.",
                    )
                )

        result.candidates = surviving
        if surviving:
            result.stages_completed.append("compliance")

        # -- Matching (deterministic) -----------------------------------
        matched: List[ResumeSchema] = []
        compliance_for_matched: List[ComplianceResultSchema] = []

        for candidate, compliance in zip(result.candidates, result.compliance):
            try:
                calculated = self.matching.calculate(requirement, candidate)
                result.matches.append(
                    MatchResultSchema(summary="deterministic", **calculated)
                )
                matched.append(candidate)
                compliance_for_matched.append(compliance)
            except Exception as exc:  # noqa: BLE001
                result.errors.append(
                    StageError(
                        stage="matching",
                        subject=candidate.full_name,
                        error_type=type(exc).__name__,
                        message="Matching failed for this candidate.",
                    )
                )

        result.candidates = matched
        result.compliance = compliance_for_matched
        if matched:
            result.stages_completed.append("matching")

        # -- Ranking (deterministic) ------------------------------------
        if result.candidates:
            try:
                result.ranking = self.ranking.rank_candidates(
                    resumes=result.candidates,
                    compliance_results=result.compliance,
                    matching_results=result.matches,
                )
                result.stages_completed.append("ranking")
            except Exception as exc:  # noqa: BLE001
                result.errors.append(
                    StageError(
                        stage="ranking",
                        error_type=type(exc).__name__,
                        message="Ranking failed.",
                    )
                )

        result.duration_seconds = time.perf_counter() - started

        logger.info("orchestration completed", extra=result.summary())
        return result
