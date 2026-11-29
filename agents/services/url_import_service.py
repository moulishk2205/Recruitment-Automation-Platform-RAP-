"""
URL import — "Add from URL" in the recruiter's UI.

    urls (1-5)
      -> WebPageSource.read()               blocked domains refused, polite fetch,
                                            MarkItDown, Gemini resume parse + fallback
      -> RecruitmentOrchestrator.evaluate_candidates()
                                            ingestion, compliance, matching, ranking —
                                            the same stages a sourcing run uses
      -> ranked candidates + one skip reason for every URL that produced none

Every submitted URL is accounted for: it is either in some ranked candidate's
provenance or in ``skipped``. Nothing is persisted here; the backend stores the
ranked candidates exactly as it stores a sourcing run's.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import List, Optional, Sequence, Set

from core.search_strategy import build_search_strategy
from orchestrator.recruitment_orchestrator import (
    OrchestrationResult,
    RecruitmentOrchestrator,
)
from providers.web_page_source import (
    PARSE_FAILED,
    SOURCE_NAME,
    SkippedUrl,
    WebPageSource,
    normalize_url,
)
from shared.logger import get_logger
from shared.schemas import RequirementSchema

logger = get_logger(__name__)


@dataclass
class UrlImportOutcome:
    result: OrchestrationResult
    skipped: List[SkippedUrl] = field(default_factory=list)
    #: True when any imported candidate's fields came from the LLM.
    used_llm: bool = False


class UrlImportService:
    """Recruiter-chosen pages in, scored candidates out."""

    def __init__(
        self,
        source: Optional[WebPageSource] = None,
        orchestrator: Optional[RecruitmentOrchestrator] = None,
    ) -> None:
        self._source = source
        self._orchestrator = orchestrator

    @property
    def source(self) -> WebPageSource:
        if self._source is None:
            self._source = WebPageSource()
        return self._source

    @property
    def orchestrator(self) -> RecruitmentOrchestrator:
        if self._orchestrator is None:
            self._orchestrator = RecruitmentOrchestrator()
        return self._orchestrator

    async def run(
        self,
        requirement: RequirementSchema,
        urls: Sequence[str],
        requirement_id: Optional[str] = None,
    ) -> UrlImportOutcome:
        strategy = build_search_strategy(requirement, requirement_id=requirement_id)
        web = await self.source.read(urls, strategy)

        result = await self.orchestrator.evaluate_candidates(
            requirement,
            web.candidates,
            provider=SOURCE_NAME,
            requirement_id=requirement_id,
        )

        # A page that was read but did not survive scoring is still reported.
        scored = _scored_candidate_ids(result)
        skipped = list(web.skipped)
        for url, candidate_id in web.imported.items():
            if candidate_id not in scored:
                skipped.append(
                    SkippedUrl(
                        url,
                        PARSE_FAILED,
                        "The page was read but could not be scored against the requirement.",
                    )
                )

        # Report skips in the order the recruiter submitted the URLs.
        order = {normalize_url(url): index for index, url in enumerate(urls)}
        skipped.sort(key=lambda s: order.get(normalize_url(s.url), len(order)))

        logger.info(
            "url import completed",
            extra={
                "requirement_id": requirement_id,
                "urls": len(urls),
                "ranked": len(result.ranking.ranked_candidates) if result.ranking else 0,
                "skipped": len(skipped),
            },
        )
        return UrlImportOutcome(result=result, skipped=skipped, used_llm=web.used_llm)


def _scored_candidate_ids(result: OrchestrationResult) -> Set[str]:
    """Every WEB source id that reached the ranking, merged records included."""
    ids: Set[str] = set()
    if result.ranking is None:
        return ids
    for entry in result.ranking.ranked_candidates:
        for provenance in entry.resume.provenance or []:
            if provenance.get("source") == SOURCE_NAME:
                ids.add(str(provenance.get("source_candidate_id")))
    return ids
