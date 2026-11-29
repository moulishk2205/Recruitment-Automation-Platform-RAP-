"""
Proxycurl candidate source — LinkedIn profiles via an authorised data API.

.. warning::
   **Proxycurl shut down on 2025-07-04**, after LinkedIn sued its operator.
   The API no longer answers. This adapter is kept only so its mapping and tests
   remain a reference; it is not enabled by default and should not be enabled.
   ``status()`` says so.

The recruiter workflow is: an agent turns a JD into a ``SearchStrategy`` and the
sourcing agent fans it across candidate providers. This adapter adds LinkedIn
coverage through **Proxycurl** (nubela.co) — a licensed people-data API — rather
than scraping LinkedIn directly. That keeps the same charter every other adapter
holds (``providers/base.py``): **authorised access only**, no scraping, browser
automation, CAPTCHA solving or rate-limit evasion by this service.

How it maps
-----------
``SearchStrategy`` → Proxycurl **Person Search** (``/api/v2/search/person/``) with
``enrich_profiles=enrich`` (note: the param is plural) so each hit comes back as a
full profile in one call.
Each profile is mapped to the internal ``SourcedCandidate`` (provenance kept:
``source = LINKEDIN``, ``source_metadata.via = PROXYCURL``).

Honest states & limits
-----------------------
- No ``PROXYCURL_API_KEY`` → ``configured = False`` and ``ProviderNotConfiguredError``
  on search (never an empty list meaning "not configured").
- Contact fields (email/phone) are **not** in the base profile — Proxycurl exposes
  them via a separate, separately-priced reveal endpoint — so they stay ``None``
  here rather than being fabricated.
- LinkedIn-centric by design. Monster/Dice have their own adapters.
- Endpoint paths/params/response follow Proxycurl's published API; confirm against
  your plan tier (search + enrich require a paid tier, and page size is capped).
"""

from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import httpx

from core.errors import ProviderNotConfiguredError
from core.search_strategy import SearchStrategy
from providers.base import CandidateSource, ProviderStatus, SourcedCandidate
from shared.logger import get_logger

logger = get_logger(__name__)

DEFAULT_TIMEOUT_SECONDS = 25.0
#: Proxycurl caps person-search page size (10 on most tiers).
MAX_PAGE_SIZE = 10

SHUTDOWN_NOTE = (
    "Proxycurl shut down on 2025-07-04 after LinkedIn's lawsuit; the API no "
    "longer answers. Kept for reference only; do not enable."
)


def _as_list(value: Any) -> List[str]:
    if isinstance(value, list):
        return [str(v).strip() for v in value if str(v).strip()]
    if isinstance(value, str) and value.strip():
        return [part.strip() for part in value.split(",") if part.strip()]
    return []


class ProxycurlCandidateSource(CandidateSource):
    """LinkedIn candidate profiles via the Proxycurl API (authorised access)."""

    NAME = "PROXYCURL"
    REQUIRES_CREDENTIALS = True

    BASE_URL = os.getenv("PROXYCURL_BASE_URL", "https://nubela.co/proxycurl")
    # Proxycurl requires the trailing slash on this endpoint.
    SEARCH_PATH = "/api/v2/search/person/"
    CREDENTIAL_ENV = ("PROXYCURL_API_KEY",)

    def __init__(
        self,
        credential: Optional[str] = None,
        client: Optional[httpx.AsyncClient] = None,
        timeout: float = DEFAULT_TIMEOUT_SECONDS,
        default_country: str = "US",
    ) -> None:
        self._credential = credential or self._credential_from_env()
        self._client = client  # injected in tests; no network
        self._timeout = timeout
        self._country = default_country

    @classmethod
    def _credential_from_env(cls) -> Optional[str]:
        for name in cls.CREDENTIAL_ENV:
            value = os.getenv(name)
            if value and value.strip():
                return value.strip()
        return None

    @property
    def configured(self) -> bool:
        return bool(self._credential)

    def status(self) -> ProviderStatus:
        base = super().status()
        return base.model_copy(update={"note": SHUTDOWN_NOTE})

    # ------------------------------------------------------------------

    def build_params(self, strategy: SearchStrategy) -> Dict[str, Any]:
        """
        Translate the provider-agnostic strategy into Proxycurl search params.

        Only parameters confirmed against Proxycurl's Person Search API are sent
        (``country`` + ``current_role_title`` + ``city``). Skill/keyword ranking
        happens downstream on the returned profiles (matching/ranking agents), so
        we don't send unconfirmed params that could 400 the whole search.
        """
        params: Dict[str, Any] = {
            "country": self._country,
            # Plural — Proxycurl's param is `enrich_profiles` (values: enrich|skip).
            "enrich_profiles": "enrich",
            "page_size": min(strategy.max_results_per_provider, MAX_PAGE_SIZE),
        }
        if strategy.job_titles:
            params["current_role_title"] = strategy.job_titles[0]
        if strategy.locations:
            params["city"] = strategy.locations[0]
        return params

    async def search(self, strategy: SearchStrategy) -> List[SourcedCandidate]:
        if not self.configured:
            raise ProviderNotConfiguredError(self.NAME)

        if not strategy.is_searchable():
            return []

        url = f"{self.BASE_URL.rstrip('/')}{self.SEARCH_PATH}"
        params = self.build_params(strategy)

        owns_client = self._client is None
        client = self._client or httpx.AsyncClient(timeout=self._timeout)
        try:
            response = await client.get(
                url,
                params=params,
                headers={
                    "Accept": "application/json",
                    "Authorization": f"Bearer {self._credential}",
                },
            )
            response.raise_for_status()
            payload = response.json()
        finally:
            if owns_client:
                await client.aclose()

        results = (payload or {}).get("results") or []
        candidates: List[SourcedCandidate] = []
        for row in results:
            if not isinstance(row, dict):
                continue
            try:
                mapped = self._map_result(row)
            except Exception as exc:  # noqa: BLE001 — one bad row must not lose the page
                logger.warning(
                    "Skipping unmappable Proxycurl result",
                    extra={"provider": self.NAME, "error_type": type(exc).__name__},
                )
                continue
            if mapped is not None:
                candidates.append(mapped)

        logger.info(
            "provider search completed",
            extra={"provider": self.NAME, "returned": len(candidates)},
        )
        return candidates[: strategy.max_results_per_provider]

    # ------------------------------------------------------------------

    def _map_result(self, row: Dict[str, Any]) -> Optional[SourcedCandidate]:
        url = row.get("linkedin_profile_url") or row.get("profile_url")
        profile = row.get("profile") if isinstance(row.get("profile"), dict) else None

        # A hit with neither a profile nor a URL cannot be traced back — skip it.
        if not profile and not url:
            return None

        if not profile:
            # Enrichment was skipped/unavailable; keep provenance so coverage is honest.
            return SourcedCandidate(
                source="LINKEDIN",
                source_candidate_id=str(url),
                profile_url=url,
                source_metadata={"via": self.NAME, "enriched": False},
            )

        identifier = profile.get("public_identifier") or url
        experiences = profile.get("experiences") or []
        current = experiences[0] if experiences and isinstance(experiences[0], dict) else {}

        location = ", ".join(
            part
            for part in (
                profile.get("city"),
                profile.get("country_full_name") or profile.get("country"),
            )
            if part
        ) or None

        education = [
            e.get("school")
            for e in (profile.get("education") or [])
            if isinstance(e, dict) and e.get("school")
        ]
        certifications = [
            c.get("name")
            for c in (profile.get("certifications") or [])
            if isinstance(c, dict) and c.get("name")
        ]

        return SourcedCandidate(
            source="LINKEDIN",
            source_candidate_id=str(identifier),
            profile_url=url,
            source_metadata={"via": self.NAME, "enriched": True},
            full_name=profile.get("full_name")
            or " ".join(
                p for p in (profile.get("first_name"), profile.get("last_name")) if p
            )
            or None,
            # Contact data is not in the base profile (separate reveal endpoint).
            email=None,
            phone=None,
            location=location,
            headline=profile.get("headline") or profile.get("occupation"),
            current_company=current.get("company"),
            current_designation=current.get("title") or profile.get("occupation"),
            total_experience=self._estimate_experience_years(experiences),
            skills=_as_list(profile.get("skills")),
            education=[str(e) for e in education],
            certifications=[str(c) for c in certifications],
            resume_text=profile.get("summary"),
        )

    @staticmethod
    def _estimate_experience_years(experiences: List[Any]) -> Optional[float]:
        """
        Rough career length from the earliest experience start year.

        Proxycurl gives no single "total years" figure; this is an estimate for
        the matching agent, not an authoritative value.
        """
        earliest: Optional[int] = None
        for exp in experiences:
            if not isinstance(exp, dict):
                continue
            starts_at = exp.get("starts_at")
            year = starts_at.get("year") if isinstance(starts_at, dict) else None
            if isinstance(year, int) and (earliest is None or year < earliest):
                earliest = year
        if earliest is None:
            return None
        current_year = datetime.now(timezone.utc).year
        span = current_year - earliest
        return float(span) if 0 <= span <= 60 else None
