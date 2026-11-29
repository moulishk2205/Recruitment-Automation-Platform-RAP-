"""
External job-board provider adapters.

**Authorised access only.** Each adapter targets the platform's official or
partner API and authenticates with credentials the operator supplies. None of
them scrape, drive a browser, solve CAPTCHAs, or work around rate limits — those
actions breach the platforms' terms of service, and the RAP backend already
holds itself to the same rule ("Never contains scraping/browser-automation").

Honest states
-------------
Without credentials an adapter is ``configured = False`` and raises
``ProviderNotConfiguredError`` when searched. It never returns an empty list to
mean "not configured": a recruiter seeing zero LinkedIn candidates must be able
to tell "LinkedIn returned nobody" from "LinkedIn was never asked".

Each adapter is therefore **INTEGRATION_READY**: the contract, request shaping,
response mapping, error handling and provenance are complete and tested against
recorded payloads. What is missing is commercial access. Endpoint paths and
response shapes below follow each platform's published partner documentation and
are marked where they must be confirmed against the contract the operator
actually signs — API surfaces differ between partner tiers.
"""

from __future__ import annotations

import os
from typing import Any, Dict, List, Optional

import httpx

from core.errors import ProviderNotConfiguredError
from core.search_strategy import SearchStrategy
from providers.base import CandidateSource, SourcedCandidate
from providers.proxycurl_source import ProxycurlCandidateSource
from providers.pdl_source import PdlCandidateSource
from shared.logger import get_logger

logger = get_logger(__name__)

DEFAULT_TIMEOUT_SECONDS = 20.0


class HttpJobBoardSource(CandidateSource):
    """
    Shared behaviour for credential-gated HTTP job boards.

    Subclasses supply the base URL, the auth header, how a strategy becomes
    query parameters, and how a response row becomes a ``SourcedCandidate``.
    """

    BASE_URL: str = ""
    SEARCH_PATH: str = ""
    #: Env var names, in priority order, holding this provider's credential.
    CREDENTIAL_ENV: tuple = ()
    #: Where results live in the JSON response.
    RESULTS_KEY: str = "results"

    def __init__(
        self,
        credential: Optional[str] = None,
        client: Optional[httpx.AsyncClient] = None,
        timeout: float = DEFAULT_TIMEOUT_SECONDS,
    ) -> None:
        self._credential = credential or self._credential_from_env()
        self._client = client  # injected in tests; no network
        self._timeout = timeout

    # ------------------------------------------------------------------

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

    # ------------------------------------------------------------------
    # Subclass hooks
    # ------------------------------------------------------------------

    def auth_headers(self) -> Dict[str, str]:
        return {"Authorization": f"Bearer {self._credential}"}

    def build_params(self, strategy: SearchStrategy) -> Dict[str, Any]:
        """Translate the provider-agnostic strategy into query parameters."""
        params: Dict[str, Any] = {
            "q": strategy.boolean_query or " ".join(strategy.mandatory_skills),
            "limit": strategy.max_results_per_provider,
        }
        if strategy.locations:
            params["location"] = strategy.locations[0]
        if strategy.min_experience_years is not None:
            params["min_experience"] = strategy.min_experience_years
        return params

    def map_row(self, row: Dict[str, Any]) -> Optional[SourcedCandidate]:
        """Map one API row onto a SourcedCandidate. None skips the row."""
        raise NotImplementedError

    # ------------------------------------------------------------------

    async def search(self, strategy: SearchStrategy) -> List[SourcedCandidate]:
        if not self.configured:
            raise ProviderNotConfiguredError(self.NAME)

        if not strategy.is_searchable():
            return []

        url = f"{self.BASE_URL.rstrip('/')}/{self.SEARCH_PATH.lstrip('/')}"
        params = self.build_params(strategy)

        owns_client = self._client is None
        client = self._client or httpx.AsyncClient(timeout=self._timeout)

        try:
            response = await client.get(
                url,
                params=params,
                headers={"Accept": "application/json", **self.auth_headers()},
            )
            response.raise_for_status()
            payload = response.json()
        finally:
            if owns_client:
                await client.aclose()

        rows = payload.get(self.RESULTS_KEY) or []
        candidates: List[SourcedCandidate] = []

        for row in rows:
            if not isinstance(row, dict):
                continue
            try:
                mapped = self.map_row(row)
            except Exception as exc:  # noqa: BLE001
                # One malformed row must not lose the rest of the page.
                logger.warning(
                    "Skipping unmappable provider row",
                    extra={"provider": self.NAME, "error_type": type(exc).__name__},
                )
                continue
            if mapped is not None:
                candidates.append(mapped)

        logger.info(
            "provider search completed",
            extra={"provider": self.NAME, "returned": len(candidates)},
        )
        return candidates

    # ------------------------------------------------------------------

    @staticmethod
    def _as_list(value: Any) -> List[str]:
        """Coerce a skills/education field that may be a list or a string."""
        if isinstance(value, list):
            return [str(v).strip() for v in value if str(v).strip()]
        if isinstance(value, str) and value.strip():
            return [part.strip() for part in value.split(",") if part.strip()]
        return []

    @staticmethod
    def _as_float(value: Any) -> Optional[float]:
        try:
            return float(value) if value is not None else None
        except (TypeError, ValueError):
            return None


# =============================================================================
# LinkedIn
# =============================================================================


class LinkedInSource(HttpJobBoardSource):
    """
    LinkedIn adapter — requires LinkedIn Talent Solutions partner access.

    LinkedIn does not offer general candidate search on its public API; access
    is granted per commercial agreement, and the available endpoints depend on
    the tier. Confirm the path and response shape against your partner contract.
    """

    NAME = "LINKEDIN"
    BASE_URL = os.getenv("LINKEDIN_API_BASE_URL", "https://api.linkedin.com/v2")
    SEARCH_PATH = "talentSearch"
    CREDENTIAL_ENV = ("LINKEDIN_ACCESS_TOKEN", "LINKEDIN_API_KEY")
    RESULTS_KEY = "elements"

    def map_row(self, row: Dict[str, Any]) -> Optional[SourcedCandidate]:
        identifier = row.get("id") or row.get("entityUrn")
        if not identifier:
            return None

        return SourcedCandidate(
            source=self.NAME,
            source_candidate_id=str(identifier),
            profile_url=row.get("publicProfileUrl") or row.get("profileUrl"),
            source_metadata={"raw_keys": sorted(row.keys())},
            full_name=row.get("fullName")
            or " ".join(
                part
                for part in (row.get("firstName"), row.get("lastName"))
                if part
            )
            or None,
            email=row.get("emailAddress"),
            location=row.get("locationName") or row.get("location"),
            headline=row.get("headline"),
            current_company=row.get("currentCompany"),
            current_designation=row.get("currentPosition") or row.get("title"),
            total_experience=self._as_float(row.get("yearsOfExperience")),
            skills=self._as_list(row.get("skills")),
            education=self._as_list(row.get("educations")),
            certifications=self._as_list(row.get("certifications")),
        )


# =============================================================================
# Dice
# =============================================================================


class DiceSource(HttpJobBoardSource):
    """Dice adapter — requires a Dice employer/API subscription."""

    NAME = "DICE"
    BASE_URL = os.getenv("DICE_API_BASE_URL", "https://api.dice.com/v1")
    SEARCH_PATH = "candidates/search"
    CREDENTIAL_ENV = ("DICE_API_KEY",)
    RESULTS_KEY = "candidates"

    def auth_headers(self) -> Dict[str, str]:
        # Dice uses an API-key header rather than a bearer token.
        return {"X-Api-Key": self._credential or ""}

    def map_row(self, row: Dict[str, Any]) -> Optional[SourcedCandidate]:
        identifier = row.get("candidateId") or row.get("id")
        if not identifier:
            return None

        return SourcedCandidate(
            source=self.NAME,
            source_candidate_id=str(identifier),
            profile_url=row.get("profileUrl"),
            source_metadata={"raw_keys": sorted(row.keys())},
            full_name=row.get("name") or row.get("fullName"),
            email=row.get("email"),
            phone=row.get("phone"),
            location=row.get("location"),
            headline=row.get("headline") or row.get("title"),
            current_company=row.get("currentEmployer"),
            current_designation=row.get("title"),
            total_experience=self._as_float(row.get("yearsExperience")),
            skills=self._as_list(row.get("skills")),
            education=self._as_list(row.get("education")),
            # Dice serves the US IT staffing market, so these fields are
            # commonly present — unlike most general job boards.
            work_authorization=row.get("workAuthorization"),
            tax_term=row.get("employmentType"),
            resume_text=row.get("resumeText"),
        )


# =============================================================================
# Monster
# =============================================================================


class MonsterSource(HttpJobBoardSource):
    """Monster adapter — requires a Monster employer API agreement."""

    NAME = "MONSTER"
    BASE_URL = os.getenv("MONSTER_API_BASE_URL", "https://api.monster.com/v2")
    SEARCH_PATH = "resume/search"
    CREDENTIAL_ENV = ("MONSTER_API_KEY",)
    RESULTS_KEY = "resumes"

    def map_row(self, row: Dict[str, Any]) -> Optional[SourcedCandidate]:
        identifier = row.get("resumeId") or row.get("id")
        if not identifier:
            return None

        return SourcedCandidate(
            source=self.NAME,
            source_candidate_id=str(identifier),
            profile_url=row.get("resumeUrl"),
            source_metadata={"raw_keys": sorted(row.keys())},
            full_name=row.get("candidateName"),
            email=row.get("email"),
            phone=row.get("phone"),
            location=row.get("location"),
            headline=row.get("objective") or row.get("title"),
            current_company=row.get("currentEmployer"),
            current_designation=row.get("desiredJobTitle") or row.get("title"),
            total_experience=self._as_float(row.get("experienceYears")),
            skills=self._as_list(row.get("skills")),
            education=self._as_list(row.get("education")),
            resume_text=row.get("resumeBody"),
        )


# =============================================================================
# Indeed
# =============================================================================


class IndeedSource(HttpJobBoardSource):
    """
    Indeed adapter — requires Indeed Resume/partner API access.

    Indeed has materially restricted programmatic resume access; confirm current
    availability with Indeed before planning around this adapter.
    """

    NAME = "INDEED"
    BASE_URL = os.getenv("INDEED_API_BASE_URL", "https://apis.indeed.com/v2")
    SEARCH_PATH = "resume/search"
    CREDENTIAL_ENV = ("INDEED_ACCESS_TOKEN", "INDEED_API_KEY")
    RESULTS_KEY = "results"

    def map_row(self, row: Dict[str, Any]) -> Optional[SourcedCandidate]:
        identifier = row.get("id") or row.get("resumeId")
        if not identifier:
            return None

        return SourcedCandidate(
            source=self.NAME,
            source_candidate_id=str(identifier),
            profile_url=row.get("url"),
            source_metadata={"raw_keys": sorted(row.keys())},
            full_name=row.get("name"),
            email=row.get("email"),
            phone=row.get("phone"),
            location=row.get("location"),
            headline=row.get("headline"),
            current_company=row.get("company"),
            current_designation=row.get("jobTitle"),
            total_experience=self._as_float(row.get("yearsOfExperience")),
            skills=self._as_list(row.get("skills")),
            education=self._as_list(row.get("education")),
            resume_text=row.get("summary"),
        )


# =============================================================================
# Naukri
# =============================================================================


class NaukriSource(HttpJobBoardSource):
    """
    Naukri adapter — requires a Naukri RMS/Resdex subscription.

    Naukri serves the Indian market. Its records carry notice period and CTC
    rather than the US work-authorization and tax-term fields.
    """

    NAME = "NAUKRI"
    BASE_URL = os.getenv("NAUKRI_API_BASE_URL", "https://api.naukri.com/v1")
    SEARCH_PATH = "resdex/search"
    CREDENTIAL_ENV = ("NAUKRI_API_KEY",)
    RESULTS_KEY = "profiles"

    def map_row(self, row: Dict[str, Any]) -> Optional[SourcedCandidate]:
        identifier = row.get("profileId") or row.get("id")
        if not identifier:
            return None

        return SourcedCandidate(
            source=self.NAME,
            source_candidate_id=str(identifier),
            profile_url=row.get("profileUrl"),
            source_metadata={"raw_keys": sorted(row.keys())},
            full_name=row.get("name"),
            email=row.get("email"),
            phone=row.get("mobile") or row.get("phone"),
            location=row.get("currentLocation"),
            headline=row.get("headline"),
            current_company=row.get("currentCompany"),
            current_designation=row.get("currentDesignation"),
            total_experience=self._as_float(row.get("totalExperience")),
            skills=self._as_list(row.get("keySkills")),
            education=self._as_list(row.get("education")),
            notice_period=row.get("noticePeriod"),
            resume_text=row.get("resumeText"),
        )


#: Every credential-gated external adapter, by name.
EXTERNAL_PROVIDERS = {
    LinkedInSource.NAME: LinkedInSource,
    DiceSource.NAME: DiceSource,
    MonsterSource.NAME: MonsterSource,
    IndeedSource.NAME: IndeedSource,
    NaukriSource.NAME: NaukriSource,
    # Proxycurl shut down on 2025-07-04; kept registered for reference and tests,
    # never enabled by default (see its status note).
    ProxycurlCandidateSource.NAME: ProxycurlCandidateSource,
    # US candidates aggregated across many portals via People Data Labs
    # (authorised, billable; opt-in only).
    PdlCandidateSource.NAME: PdlCandidateSource,
}
