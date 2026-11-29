"""
Provider router.

Fans a single search strategy out across every enabled provider, concurrently,
and collects the results.

Partial failure is the normal case
----------------------------------
Job boards rate-limit, time out and return 500s routinely. If LinkedIn fails but
Dice and Monster succeed, the recruiter should get the Dice and Monster
candidates — not an error page. So a provider failure is *recorded* on that
provider's ``ProviderSearchResult`` and the run continues.

The failure is never hidden, though. The caller can always see which providers
succeeded, which failed and why, so "we found 12 candidates" is never silently
"we found 12 candidates from half the sources we claimed to search".
"""

from __future__ import annotations

import asyncio
import time
from typing import Dict, List, Optional, Sequence

from core.errors import ProviderNotConfiguredError
from core.search_strategy import SearchStrategy
from providers.base import CandidateSource, ProviderSearchResult, ProviderStatus
from shared.logger import get_logger

logger = get_logger(__name__)

DEFAULT_PROVIDER_TIMEOUT_SECONDS = 25.0


class ProviderRouter:
    """Routes a search strategy to the enabled providers, concurrently."""

    def __init__(
        self,
        providers: Sequence[CandidateSource],
        timeout_seconds: float = DEFAULT_PROVIDER_TIMEOUT_SECONDS,
    ) -> None:
        self.providers = list(providers)
        self.timeout_seconds = timeout_seconds

    # ------------------------------------------------------------------

    def statuses(self) -> List[ProviderStatus]:
        """Readiness of every registered provider."""
        return [provider.status() for provider in self.providers]

    def configured_providers(self) -> List[CandidateSource]:
        return [p for p in self.providers if p.configured]

    # ------------------------------------------------------------------

    async def search_all(
        self, strategy: SearchStrategy
    ) -> List[ProviderSearchResult]:
        """
        Search every provider concurrently.

        Returns one result per provider — including failures — so the caller can
        report honest coverage. Never raises for a provider-level failure.
        """
        if not self.providers:
            return []

        results = await asyncio.gather(
            *(self._search_one(p, strategy) for p in self.providers),
            return_exceptions=False,
        )

        succeeded = sum(1 for r in results if r.succeeded)
        total = sum(r.count for r in results)

        logger.info(
            "provider fan-out completed",
            extra={
                "providers": len(results),
                "succeeded": succeeded,
                "failed": len(results) - succeeded,
                "candidates": total,
            },
        )
        return results

    # ------------------------------------------------------------------

    def _timeout_for(self, provider: CandidateSource) -> float:
        """
        The provider's own budget when it declares one, else the router's.

        Polite crawling is slow by design: Hacker News asks for 30s between
        page requests, so its cold run needs minutes, not the 25s default.
        """
        declared = getattr(provider, "timeout_seconds", None)
        if isinstance(declared, (int, float)) and declared > 0:
            return float(max(declared, self.timeout_seconds))
        return self.timeout_seconds

    async def _search_one(
        self, provider: CandidateSource, strategy: SearchStrategy
    ) -> ProviderSearchResult:
        """Search one provider, converting every failure mode into a result."""
        started = time.perf_counter()

        def elapsed_ms() -> int:
            return int((time.perf_counter() - started) * 1000)

        timeout = self._timeout_for(provider)
        try:
            candidates = await asyncio.wait_for(
                provider.search(strategy), timeout=timeout
            )
            return ProviderSearchResult(
                provider=provider.NAME,
                succeeded=True,
                candidates=list(candidates),
                duration_ms=elapsed_ms(),
            )

        except ProviderNotConfiguredError as exc:
            # Not an error condition — an honest "this source was not searched".
            logger.info(
                "provider skipped: not configured",
                extra={"provider": provider.NAME},
            )
            return ProviderSearchResult(
                provider=provider.NAME,
                succeeded=False,
                error=exc.message,
                error_code=exc.code,
                duration_ms=elapsed_ms(),
            )

        except asyncio.TimeoutError:
            logger.warning(
                "provider timed out",
                extra={
                    "provider": provider.NAME,
                    "timeout_seconds": timeout,
                },
            )
            return ProviderSearchResult(
                provider=provider.NAME,
                succeeded=False,
                error=f"Provider timed out after {timeout}s.",
                error_code="PROVIDER_TIMEOUT",
                duration_ms=elapsed_ms(),
            )

        except Exception as exc:  # noqa: BLE001
            # One provider's bad day must not take down the sourcing run.
            logger.warning(
                "provider failed",
                extra={
                    "provider": provider.NAME,
                    "error_type": type(exc).__name__,
                },
            )
            return ProviderSearchResult(
                provider=provider.NAME,
                succeeded=False,
                # Type only — an upstream message could carry a credential.
                error=f"Provider error ({type(exc).__name__}).",
                error_code="PROVIDER_ERROR",
                duration_ms=elapsed_ms(),
            )


# =============================================================================
# Construction from configuration
# =============================================================================


def build_router(
    enabled: Optional[Sequence[str]] = None,
    internal_pool: Optional[Sequence] = None,
    internal_reader=None,
    timeout_seconds: float = DEFAULT_PROVIDER_TIMEOUT_SECONDS,
) -> ProviderRouter:
    """
    Build a router from ``SOURCING_ENABLED_PROVIDERS``.

    Unknown names are logged and skipped rather than raising: a typo in
    configuration should degrade one provider, not prevent the service starting.
    There is no synthetic/mock source: every provider here returns real people,
    so ``mock`` in the setting is treated as an unknown name.
    """
    from providers.internal_provider import InternalCandidateSource
    from providers.job_boards import EXTERNAL_PROVIDERS
    from shared.config import Settings

    names = [
        n.strip().upper()
        for n in (enabled if enabled is not None else Settings.SOURCING_ENABLED_PROVIDERS)
        if n and n.strip()
    ]

    providers: List[CandidateSource] = []

    for name in names:
        if name == "INTERNAL":
            providers.append(
                InternalCandidateSource(pool=internal_pool, reader=internal_reader)
            )
        elif name in PUBLIC_SOURCES:
            source = _build_public_source(name)
            if source is not None:
                providers.append(source)
        elif name in EXTERNAL_PROVIDERS:
            providers.append(EXTERNAL_PROVIDERS[name]())
        else:
            logger.warning("Unknown sourcing provider ignored", extra={"provider": name})

    return ProviderRouter(providers=providers, timeout_seconds=timeout_seconds)


#: Sources that need no commercial agreement: candidate-published public pages,
#: official APIs, and resumes the team already holds.
PUBLIC_SOURCES = ("HACKER_NEWS", "GITHUB", "RESUME_INBOX")


def _build_public_source(name: str) -> Optional[CandidateSource]:
    """Construct one public source; a missing optional module skips it, logged."""
    try:
        if name == "HACKER_NEWS":
            from providers.hacker_news_source import HackerNewsSource

            return HackerNewsSource()
        if name == "GITHUB":
            from providers.github_source import GitHubSource

            return GitHubSource()
        if name == "RESUME_INBOX":
            from providers.resume_inbox_source import ResumeInboxSource

            return ResumeInboxSource()
    except Exception as exc:  # noqa: BLE001 — one source must not stop the service starting
        logger.warning(
            "Sourcing provider unavailable; skipped",
            extra={"provider": name, "error_type": type(exc).__name__},
        )
    return None
