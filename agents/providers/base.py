"""
Candidate source provider contract.

Every sourcing provider — a job board, an internal ATS, a public source —
implements ``CandidateSource``. The orchestrator only ever talks to this interface, so
adding a board means adding one adapter and changing nothing else.

Provenance is mandatory
-----------------------
Every result carries where it came from, its id on that platform, its profile
URL, and when it was retrieved. That is not bookkeeping: a recruiter contacting
someone must be able to see which platform surfaced them, and a candidate
exercising a data-subject request must be traceable to a source. Provenance is
never dropped during normalisation, deduplication, or merging.

Authorisation
-------------
Adapters use **authorised, polite access only**: official APIs, permitted
exports, and public pages candidates published for recruiters to read, fetched
with robots.txt honoured, an honest User-Agent, a low request rate and caching.
Never login automation, CAPTCHA solving, proxy rotation, browser-fingerprint
spoofing or any other anti-bot evasion, and never scraping LinkedIn, Indeed,
Dice or Monster. That is a legal boundary (those actions breach the platforms'
terms) and an architectural one the RAP backend shares.

A provider without credentials reports ``configured = False`` and raises
``ProviderNotConfiguredError`` when searched. It does **not** return an empty
list — "searched and found nobody" and "never searched" must stay
distinguishable, or the recruiter is misled about coverage.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field

from core.search_strategy import SearchStrategy


class ProviderStatus(BaseModel):
    """What a provider reports about its own readiness."""

    name: str
    configured: bool
    requires_credentials: bool
    # One of: IMPLEMENTED | INTEGRATION_READY | REQUIRES_CREDENTIALS
    integration_state: str
    note: Optional[str] = None


class SourcedCandidate(BaseModel):
    """
    A candidate as returned by a provider, before normalisation.

    Field names mirror the internal ``ResumeSchema`` where they overlap, so
    ingestion is a mapping rather than a translation.
    """

    # ---- Provenance (never dropped) ----------------------------------------
    source: str = Field(description="Provider name, e.g. LINKEDIN.")
    source_candidate_id: str = Field(description="Stable id on that platform.")
    profile_url: Optional[str] = None
    retrieved_at: str = Field(default_factory=lambda: _utc_now())
    source_metadata: Dict[str, Any] = Field(default_factory=dict)

    # ---- Identity -----------------------------------------------------------
    full_name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    location: Optional[str] = None

    # ---- Professional -------------------------------------------------------
    headline: Optional[str] = None
    current_company: Optional[str] = None
    current_designation: Optional[str] = None
    total_experience: Optional[float] = None
    skills: List[str] = Field(default_factory=list)
    education: List[str] = Field(default_factory=list)
    certifications: List[str] = Field(default_factory=list)

    # ---- US IT staffing -----------------------------------------------------
    work_authorization: Optional[str] = None
    tax_term: Optional[str] = None
    notice_period: Optional[str] = None

    # ---- Documents ----------------------------------------------------------
    resume_text: Optional[str] = None


class ProviderSearchResult(BaseModel):
    """
    The outcome of one provider search.

    Carries ``succeeded`` explicitly so a partial failure is visible rather than
    silently indistinguishable from an empty result set.
    """

    provider: str
    succeeded: bool
    candidates: List[SourcedCandidate] = Field(default_factory=list)
    error: Optional[str] = None
    error_code: Optional[str] = None
    duration_ms: Optional[int] = None

    @property
    def count(self) -> int:
        return len(self.candidates)


def _utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


class CandidateSource(ABC):
    """Base class every provider adapter implements."""

    #: Provider name. Should match the backend's ``CandidateSource`` enum where
    #: one exists (LINKEDIN, DICE, MONSTER, INTERNAL, REFERRAL, DIRECT).
    NAME: str = "UNKNOWN"

    #: False for the internal provider and the public sources.
    REQUIRES_CREDENTIALS: bool = True

    @property
    @abstractmethod
    def configured(self) -> bool:
        """True when this provider holds the credentials it needs."""
        raise NotImplementedError

    @abstractmethod
    async def search(self, strategy: SearchStrategy) -> List[SourcedCandidate]:
        """
        Search for candidates matching the strategy.

        Raises
        ------
        ProviderNotConfiguredError
            No authorised credentials. Never returns [] to mean this.
        """
        raise NotImplementedError

    def status(self) -> ProviderStatus:
        """Report readiness. Used by /health and the orchestrator."""
        if not self.REQUIRES_CREDENTIALS or self.configured:
            state = "IMPLEMENTED"
        else:
            state = "REQUIRES_CREDENTIALS"

        return ProviderStatus(
            name=self.NAME,
            configured=self.configured,
            requires_credentials=self.REQUIRES_CREDENTIALS,
            integration_state=state,
            note=(
                None
                if self.configured
                else "Authorised API credentials required; provider not queried."
            ),
        )
