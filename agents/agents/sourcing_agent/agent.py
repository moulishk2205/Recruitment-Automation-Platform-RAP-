"""
Sourcing agent.

Owns one stage of the recruitment pipeline: **requirement -> candidate pool**.

    RequirementSchema
        -> SearchStrategy        (deterministic)
        -> ProviderRouter        (concurrent fan-out)
        -> ingestion             (validate, normalise, deduplicate)
        -> canonical candidates

The agent does no scoring. Deciding how good a candidate is belongs to the
matching agent, which is deterministic and explainable. Keeping retrieval and
judgement apart means a change to search recall cannot quietly change anyone's
score.

Strategy generation is deterministic — no LLM. The same requirement always
produces the same search, so a sourcing run can be repeated and audited.
"""

from __future__ import annotations

from typing import List, Optional, Sequence

from pydantic import BaseModel, Field

from core.ingestion import IngestionResult, ingest
from core.search_strategy import SearchStrategy, build_search_strategy
from providers.base import ProviderSearchResult
from providers.router import ProviderRouter, build_router
from shared.logger import get_logger
from shared.schemas import RequirementSchema

logger = get_logger(__name__)


class SourcingOutcome(BaseModel):
    """Everything one sourcing run produced, including how well it went."""

    strategy: SearchStrategy
    provider_results: List[ProviderSearchResult] = Field(default_factory=list)
    ingestion: IngestionResult

    @property
    def candidate_count(self) -> int:
        return len(self.ingestion.candidates)

    @property
    def providers_succeeded(self) -> List[str]:
        return [r.provider for r in self.provider_results if r.succeeded]

    @property
    def providers_failed(self) -> List[str]:
        return [r.provider for r in self.provider_results if not r.succeeded]

    @property
    def is_partial(self) -> bool:
        """
        True when some providers failed.

        Surfaced so the UI can say "12 candidates from 2 of 3 sources" rather
        than implying full coverage of a search that was only partly executed.
        """
        return bool(self.providers_failed) and bool(self.providers_succeeded)

    def coverage_note(self) -> str:
        """A human-readable statement of what was actually searched."""
        succeeded = self.providers_succeeded
        failed = self.providers_failed

        if not succeeded and not failed:
            return "No sourcing providers were enabled."
        if not succeeded:
            return f"All {len(failed)} provider(s) failed; no candidates retrieved."
        if not failed:
            return (
                f"{self.candidate_count} candidate(s) from "
                f"{len(succeeded)} provider(s)."
            )
        return (
            f"{self.candidate_count} candidate(s) from {len(succeeded)} of "
            f"{len(succeeded) + len(failed)} provider(s). "
            f"Unavailable: {', '.join(failed)}."
        )


class SourcingAgent:
    """Requirement in, canonical candidate pool out."""

    def __init__(self, router: Optional[ProviderRouter] = None) -> None:
        # Built lazily from config when not injected, so constructing the agent
        # never touches the environment in tests.
        self._router = router

    @property
    def router(self) -> ProviderRouter:
        if self._router is None:
            self._router = build_router()
        return self._router

    async def source(
        self,
        requirement: RequirementSchema,
        requirement_id: Optional[str] = None,
        max_results_per_provider: int = 50,
    ) -> SourcingOutcome:
        """
        Run one sourcing pass.

        Never raises for a provider failure — those are recorded per provider so
        a partial result is still returned and clearly labelled.
        """
        strategy = build_search_strategy(
            requirement,
            requirement_id=requirement_id,
            max_results_per_provider=max_results_per_provider,
        )

        logger.info(
            "sourcing started",
            extra={
                "requirement_id": requirement_id,
                "titles": len(strategy.job_titles),
                "mandatory_skills": len(strategy.mandatory_skills),
                "searchable": strategy.is_searchable(),
            },
        )

        if not strategy.is_searchable():
            # Refusing to search on nothing is deliberate: an unconstrained
            # query returns the whole board and reads as a successful search.
            logger.warning(
                "sourcing skipped: strategy has no title, skills or keywords",
                extra={"requirement_id": requirement_id},
            )
            return SourcingOutcome(
                strategy=strategy,
                provider_results=[],
                ingestion=ingest([]),
            )

        provider_results = await self.router.search_all(strategy)
        ingestion = ingest(provider_results)

        logger.info(
            "sourcing completed",
            extra={
                "requirement_id": requirement_id,
                "canonical_candidates": len(ingestion.candidates),
                "providers_succeeded": len(
                    [r for r in provider_results if r.succeeded]
                ),
            },
        )

        return SourcingOutcome(
            strategy=strategy,
            provider_results=provider_results,
            ingestion=ingestion,
        )
