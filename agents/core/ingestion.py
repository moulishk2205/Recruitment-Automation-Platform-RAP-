"""
Candidate ingestion pipeline.

Turns raw provider output into canonical candidates:

    Provider results
        -> validation      (drop records too thin to be useful)
        -> normalisation   (skills, phone, enums)
        -> deduplication   (cross-source merge)
        -> canonical candidates

Normalisation happens **before** deduplication deliberately. Dedup compares
identifiers, and unnormalised phone numbers ("+1 555-010-0100" vs
"5550100100") would look like different people. Normalising first is what makes
the merge work at all.

Nothing here persists anything — the backend is the system of record (§4).
"""

from __future__ import annotations

import re
from typing import Any, Dict, List, Optional, Sequence, Tuple
from urllib.parse import urlparse

from pydantic import BaseModel, Field

from core.dedup import (
    CandidateProvenance,
    DeduplicatedCandidate,
    deduplicate,
    find_possible_duplicates,
)
from core.enums import normalize_tax_term, normalize_work_authorization
from providers.base import ProviderSearchResult, SourcedCandidate
from shared.logger import get_logger
from shared.schemas import ResumeSchema
from shared.skill_normalizer import SkillNormalizer

logger = get_logger(__name__)


class IngestionReport(BaseModel):
    """What ingestion did, in numbers the recruiter's UI can show honestly."""

    received: int = 0
    rejected: int = 0
    normalised: int = 0
    canonical: int = 0
    merged: int = 0
    possible_duplicates: int = 0
    rejection_reasons: List[str] = Field(default_factory=list)


class IngestionResult(BaseModel):
    candidates: List[DeduplicatedCandidate] = Field(default_factory=list)
    report: IngestionReport = Field(default_factory=IngestionReport)
    #: Index pairs sharing a weak signature — for human review, not auto-merge.
    review_pairs: List[Tuple[int, int]] = Field(default_factory=list)


def validate_candidate(candidate: SourcedCandidate) -> Optional[str]:
    """
    Decide whether a record is usable. Returns a rejection reason, or None.

    The bar is deliberately low. This rejects records that cannot be acted on at
    all — no provenance, or no identifying information whatsoever. It does not
    reject weak candidates; that judgement belongs to the deterministic scorer,
    which is explainable and auditable.
    """
    if not candidate.source or not candidate.source_candidate_id:
        return "missing provenance (source or source_candidate_id)"

    has_identity = any(
        [
            candidate.full_name and candidate.full_name.strip(),
            candidate.email and candidate.email.strip(),
            candidate.profile_url and candidate.profile_url.strip(),
        ]
    )
    if not has_identity:
        return "no identifying information (name, email or profile URL)"

    has_substance = any(
        [
            candidate.skills,
            candidate.resume_text and candidate.resume_text.strip(),
            candidate.current_designation,
            candidate.headline,
        ]
    )
    if not has_substance:
        return "no professional information to evaluate"

    return None


def normalize_candidate(candidate: SourcedCandidate) -> SourcedCandidate:
    """
    Canonicalise a record in place-safe fashion (returns a copy).

    Raw values are preserved in ``source_metadata`` so the original is never
    lost — a recruiter may need to see exactly what the provider said.
    """
    normalised = candidate.model_copy(deep=True)

    if normalised.skills:
        raw_skills = list(normalised.skills)
        seen = set()
        canonical: List[str] = []
        for skill in raw_skills:
            if not skill or not skill.strip():
                continue
            value = SkillNormalizer.normalize(skill)
            if value and value not in seen:
                seen.add(value)
                canonical.append(value)
        normalised.skills = canonical

        normalised.source_metadata = dict(normalised.source_metadata or {})
        normalised.source_metadata["raw_skills"] = raw_skills

    # US staffing enums to the backend's exact vocabulary. Unrecognised values
    # become None rather than being passed through and failing validation later.
    if normalised.work_authorization:
        mapped = normalize_work_authorization(normalised.work_authorization)
        normalised.source_metadata = dict(normalised.source_metadata or {})
        normalised.source_metadata["raw_work_authorization"] = (
            normalised.work_authorization
        )
        normalised.work_authorization = mapped.value if mapped else None

    if normalised.tax_term:
        mapped_term = normalize_tax_term(normalised.tax_term)
        normalised.source_metadata = dict(normalised.source_metadata or {})
        normalised.source_metadata["raw_tax_term"] = normalised.tax_term
        normalised.tax_term = mapped_term.value if mapped_term else None

    for field in ("full_name", "location", "current_company", "current_designation"):
        value = getattr(normalised, field, None)
        if isinstance(value, str):
            setattr(normalised, field, " ".join(value.split()) or None)

    if normalised.email:
        normalised.email = normalised.email.strip().lower() or None

    return normalised


def ingest(
    provider_results: Sequence[ProviderSearchResult],
) -> IngestionResult:
    """Run the full ingestion pipeline over the router's output."""
    report = IngestionReport()
    accepted: List[SourcedCandidate] = []

    for result in provider_results:
        for candidate in result.candidates:
            report.received += 1

            reason = validate_candidate(candidate)
            if reason:
                report.rejected += 1
                entry = f"{candidate.source}: {reason}"
                if entry not in report.rejection_reasons:
                    report.rejection_reasons.append(entry)
                continue

            accepted.append(normalize_candidate(candidate))

    report.normalised = len(accepted)

    canonical = deduplicate(accepted)
    report.canonical = len(canonical)
    report.merged = sum(1 for c in canonical if c.is_merged)

    review_pairs = find_possible_duplicates(canonical)
    report.possible_duplicates = len(review_pairs)

    logger.info(
        "ingestion completed",
        extra={
            "received": report.received,
            "rejected": report.rejected,
            "canonical": report.canonical,
            "merged": report.merged,
        },
    )

    return IngestionResult(
        candidates=canonical, report=report, review_pairs=review_pairs
    )


def to_resume_schema(
    candidate: SourcedCandidate,
    sources: Optional[Sequence[CandidateProvenance]] = None,
) -> ResumeSchema:
    """
    Project a sourced candidate onto the internal schema used for scoring.

    Provenance rides along: ``sources`` is every record dedup merged into this
    one (``DeduplicatedCandidate.sources``). Without it the candidate is treated
    as a single-source record. Dropping it here is what used to lose provenance
    between sourcing and ranking.
    """
    metadata = candidate.source_metadata or {}
    entries = (
        list(sources)
        if sources
        else [CandidateProvenance.from_candidate(candidate)]
    )
    # After a merge the canonical profile_url is the first source's; a GitHub
    # or LinkedIn page found by another source is still that person's profile.
    source_urls = [candidate.profile_url] + [entry.profile_url for entry in entries]

    return ResumeSchema(
        full_name=candidate.full_name,
        email=candidate.email,
        phone=candidate.phone,
        location=candidate.location,
        total_experience=candidate.total_experience,
        current_company=candidate.current_company,
        current_designation=candidate.current_designation,
        notice_period=candidate.notice_period,
        skills=list(candidate.skills or []),
        education=list(candidate.education or []),
        certifications=list(candidate.certifications or []),
        github=_first_url(metadata.get("github"), *source_urls, host="github.com"),
        # LinkedIn only. An HN comment or GitHub profile is never a LinkedIn
        # URL, and labelling it as one misleads the recruiter about the source.
        linkedin=_first_url(
            metadata.get("linkedin"), *source_urls, host="linkedin.com"
        ),
        portfolio=_first_url(metadata.get("portfolio")),
        work_authorization=candidate.work_authorization,
        tax_term=candidate.tax_term,
        provenance=[entry.model_dump() for entry in entries],
        handle=_handle(metadata),
        willing_to_relocate=_relocation_answer(metadata.get("relocate")),
    )


def linkedin_url_or_none(value: Optional[str]) -> Optional[str]:
    """Return ``value`` only when it is a linkedin.com URL; otherwise None."""
    return _first_url(value, host="linkedin.com")


def _first_url(*values: Any, host: Optional[str] = None) -> Optional[str]:
    """
    First value that is a usable URL, optionally restricted to one host.

    Scheme-less values ("linkedin.com/in/x") are accepted, as resumes and
    providers write them that way, and returned with ``https://`` added.
    """
    for value in values:
        url = _as_http_url(value)
        if url and (host is None or _url_host_is(url, host)):
            return url
    return None


def _as_http_url(value: Any) -> Optional[str]:
    """``value`` as an http(s) URL with a dotted host, or None."""
    if not isinstance(value, str) or not value.strip():
        return None
    url = value.strip()
    if "://" not in url:
        url = f"https://{url}"
    parsed = urlparse(url)
    if parsed.scheme.lower() not in ("http", "https"):
        return None
    if not parsed.hostname or "." not in parsed.hostname:
        return None
    return url


def _url_host_is(value: Optional[str], host: str) -> bool:
    """True when the URL's host is ``host`` or a subdomain of it."""
    url = _as_http_url(value)
    if url is None:
        return False
    hostname = (urlparse(url).hostname or "").lower()
    return hostname == host or hostname.endswith(f".{host}")


def _handle(metadata: Dict[str, Any]) -> Optional[str]:
    """The platform username a provider reported, if any. Never a name."""
    for key in ("handle", "username", "login"):
        value = metadata.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
    return None


#: A clear answer to "willing to relocate?", read from its first word. Hedged
#: answers ("Maybe", "Depends", "Open to discussion") stay unknown. A qualified
#: yes ("Yes (US only)", "Yes, with visa sponsorship") is still a yes.
_RELOCATE_YES_RE = re.compile(
    r"(?:yes|yeah|yep|sure|willing|absolutely|definitely)\b"
    r"|open\b(?=\s*(?:$|[.,;:!(]|to\s+(?:it|relocat)))",
    re.IGNORECASE,
)
_RELOCATE_NO_RE = re.compile(r"(?:no|nope|not|never|unlikely)\b", re.IGNORECASE)


def _relocation_answer(value: Any) -> Optional[bool]:
    """The candidate's own stated relocation answer, or None when unclear."""
    if isinstance(value, bool):
        return value
    if not isinstance(value, str):
        return None
    text = value.strip()
    if _RELOCATE_NO_RE.match(text):
        return False
    if _RELOCATE_YES_RE.match(text):
        return True
    return None
