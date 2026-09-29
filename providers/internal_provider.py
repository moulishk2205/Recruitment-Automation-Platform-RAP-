"""
Internal candidate source — the organisation's own existing candidate pool.

**This is the database team's plug-in point.**

The AI service holds no database (§4), so it cannot query the internal ATS
itself. Instead this provider searches a candidate pool that is *supplied to it*
— today from the request context the backend sends, later from whatever the
database team builds behind the backend.

The seam is ``CandidatePoolReader``. When persistence lands, the database team
implements that one method against Postgres and passes it in. Nothing else in
the AI layer changes: not the orchestrator, not ingestion, not matching.

The backend's own rule is "internal DB first, then external portals"
(``SourcingService.createRequest`` defaults sources to
``['INTERNAL', 'DICE', 'MONSTER']``), so this provider is normally searched
first — internal candidates cost nothing and are already known to be reachable.
"""

from __future__ import annotations

from typing import Callable, List, Optional, Sequence

from core.search_strategy import SearchStrategy
from providers.base import CandidateSource, SourcedCandidate
from shared.logger import get_logger
from shared.skill_normalizer import SkillNormalizer

logger = get_logger(__name__)

#: The seam the database team implements: given a strategy, return candidates.
#: A synchronous callable keeps the contract trivial to satisfy from either a
#: list (today) or a repository query (later).
CandidatePoolReader = Callable[[SearchStrategy], Sequence[SourcedCandidate]]


class InternalCandidateSource(CandidateSource):
    """Searches an injected internal candidate pool."""

    NAME = "INTERNAL"
    REQUIRES_CREDENTIALS = False

    def __init__(
        self,
        pool: Optional[Sequence[SourcedCandidate]] = None,
        reader: Optional[CandidatePoolReader] = None,
    ) -> None:
        """
        Parameters
        ----------
        pool:
            A fixed list of candidates, e.g. supplied inline by the backend.
        reader:
            A callable resolving the pool per search. This is the interface the
            database team implements; it takes precedence over ``pool``.
        """
        self._pool = list(pool or [])
        self._reader = reader

    @property
    def configured(self) -> bool:
        # Always usable: an empty internal pool is a legitimate state, unlike a
        # missing credential.
        return True

    async def search(self, strategy: SearchStrategy) -> List[SourcedCandidate]:
        """Filter the internal pool against the strategy."""
        if not strategy.is_searchable():
            return []

        pool = list(self._reader(strategy)) if self._reader else list(self._pool)

        matched = [c for c in pool if self._matches(c, strategy)]
        matched = matched[: strategy.max_results_per_provider]

        logger.info(
            "internal search completed",
            extra={"pool_size": len(pool), "matched": len(matched)},
        )
        return matched

    # ------------------------------------------------------------------

    @staticmethod
    def _matches(candidate: SourcedCandidate, strategy: SearchStrategy) -> bool:
        """
        Decide whether an internal candidate is worth surfacing.

        Intentionally permissive: this is *retrieval*, not scoring. Deciding how
        good a candidate is belongs to the matching engine, which is
        deterministic and explainable. Filtering hard here would silently drop
        people before they were ever scored.
        """
        if strategy.mandatory_skills:
            candidate_skills = {
                SkillNormalizer.normalize(s) for s in (candidate.skills or [])
            }
            required = {
                SkillNormalizer.normalize(s) for s in strategy.mandatory_skills
            }
            # At least one required skill — not all. Partial matches still go to
            # the scorer, which weighs them properly.
            if candidate_skills and not (candidate_skills & required):
                return False

        if (
            strategy.min_experience_years is not None
            and candidate.total_experience is not None
        ):
            # One year of slack: resume-stated experience is approximate, and a
            # hard cut here would drop near-misses the scorer would rank well.
            if candidate.total_experience < strategy.min_experience_years - 1:
                return False

        return True
