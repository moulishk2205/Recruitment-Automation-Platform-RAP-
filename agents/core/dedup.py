"""
Cross-source candidate deduplication.

The same person routinely appears on LinkedIn, Dice and the internal ATS. They
must be merged into one canonical candidate, with every source preserved.

Asymmetric risk
---------------
The two failure modes are not equally bad:

* **False negative** (same person kept as two records) — the recruiter sees a
  duplicate. Annoying, self-correcting, harmless.
* **False positive** (two different people merged) — one person's contact
  details are attached to another's experience. The recruiter may contact the
  wrong person, or reject someone based on a stranger's history. This is a real
  harm to a real person, and it is silent.

So this module is deliberately conservative. Strong identifiers (email, phone,
profile URL, same-source id) merge outright. Weak signals (name, company,
location) never merge on their own — a name alone is not identity, and matching
on names disproportionately conflates people from naming traditions with a
narrow surname distribution.
"""

from __future__ import annotations

import re
from typing import Any, Dict, List, Optional, Sequence, Set, Tuple

from pydantic import BaseModel, Field

from providers.base import SourcedCandidate
from shared.logger import get_logger

logger = get_logger(__name__)


class CandidateProvenance(BaseModel):
    """One source that contributed to a canonical candidate."""

    source: str
    source_candidate_id: str
    #: The exact page the record was found on (the wire's ``sourceUrl``).
    profile_url: Optional[str] = None
    retrieved_at: Optional[str] = None
    #: How it was acquired: PUBLIC_PAGE | OFFICIAL_API | EMAIL_ATTACHMENT |
    #: MANUAL_UPLOAD | INTERNAL_DB. Read from the provider's source_metadata.
    method: Optional[str] = None
    #: Short human-readable note a recruiter can check, e.g.
    #: "File jane_resume.pdf in resume inbox (monster/)".
    evidence: Optional[str] = None

    @classmethod
    def from_candidate(cls, candidate: SourcedCandidate) -> "CandidateProvenance":
        """Provenance for one source record, exactly as the provider reported it."""
        metadata = candidate.source_metadata or {}
        return cls(
            source=candidate.source,
            source_candidate_id=candidate.source_candidate_id,
            profile_url=candidate.profile_url,
            retrieved_at=candidate.retrieved_at,
            method=_metadata_text(metadata, "method"),
            evidence=_metadata_text(metadata, "evidence"),
        )


#: source_metadata keys that identify a person on another platform. Carried
#: across a merge (first non-empty wins) so the canonical record keeps them.
IDENTITY_METADATA_KEYS = ("handle", "github", "linkedin", "portfolio")

#: source_metadata keys holding the candidate's own answers as a source reported
#: them (an HN "Willing to relocate: Yes" / "Remote: Yes" line). Carried the same
#: way, so the answer survives when an earlier provider's record is the base.
#: Ingestion reads "relocate" into ResumeSchema.willing_to_relocate.
STATED_PREFERENCE_METADATA_KEYS = ("relocate", "remote")


def _metadata_text(metadata: Dict[str, Any], key: str) -> Optional[str]:
    value = metadata.get(key)
    if isinstance(value, str) and value.strip():
        return value.strip()
    return None


class DeduplicatedCandidate(BaseModel):
    """A canonical candidate merged from one or more source records."""

    candidate: SourcedCandidate
    sources: List[CandidateProvenance] = Field(default_factory=list)
    duplicate_count: int = 0
    confidence: float = Field(default=1.0, ge=0.0, le=1.0)
    matched_fields: List[str] = Field(default_factory=list)

    @property
    def is_merged(self) -> bool:
        return self.duplicate_count > 0


# -----------------------------------------------------------------------------
# Normalisation of identifiers
# -----------------------------------------------------------------------------


def normalize_email(value: Optional[str]) -> Optional[str]:
    """Lower-case and trim. Nothing more."""
    if not value:
        return None
    cleaned = value.strip().lower()
    return cleaned if "@" in cleaned and len(cleaned) > 3 else None


def normalize_phone(value: Optional[str]) -> Optional[str]:
    """
    Reduce a phone number to comparable digits.

    Keeps the last 10 digits, which makes "+1 555 010 0100",
    "(555) 010-0100" and "555-010-0100" compare equal without needing a
    country-code database. Shorter strings are rejected as too weak to identify
    anyone — a 4-digit extension would collide constantly.
    """
    if not value:
        return None
    digits = re.sub(r"\D", "", value)
    if len(digits) < 10:
        return None
    return digits[-10:]


#: Query parameters that identify the page itself rather than track the visit.
#: news.ycombinator.com/item?id=N is a different page for every N; dropping the
#: id would make every HN comment "the same profile" and merge strangers.
_IDENTIFYING_QUERY_PARAMS = {"id"}


def normalize_profile_url(value: Optional[str]) -> Optional[str]:
    """
    Strip scheme, www, fragment, trailing slash and tracking query parameters.

    Identifying parameters (``id``) are kept, sorted, so ``?utm=x`` variants of
    one profile compare equal while two different HN items do not.
    """
    if not value:
        return None
    cleaned = value.strip().lower()
    cleaned = re.sub(r"^https?://", "", cleaned)
    cleaned = re.sub(r"^www\.", "", cleaned)
    cleaned, _, query = cleaned.split("#")[0].partition("?")
    cleaned = cleaned.rstrip("/")
    if not cleaned:
        return None

    identifying = sorted(
        part
        for part in query.split("&")
        if "=" in part and part.split("=", 1)[0] in _IDENTIFYING_QUERY_PARAMS
    )
    return f"{cleaned}?{'&'.join(identifying)}" if identifying else cleaned


def normalize_name(value: Optional[str]) -> Optional[str]:
    """Collapse whitespace and case. Used only as a weak corroborating signal."""
    if not value:
        return None
    cleaned = re.sub(r"[^a-z\s]", "", value.strip().lower())
    cleaned = " ".join(cleaned.split())
    return cleaned or None


# -----------------------------------------------------------------------------
# Identity keys
# -----------------------------------------------------------------------------


def strong_keys(candidate: SourcedCandidate) -> Set[Tuple[str, str]]:
    """
    Identifiers strong enough to merge on alone.

    Each is a ``(kind, value)`` pair. Two records sharing any one of these are
    the same person with high confidence.
    """
    keys: Set[Tuple[str, str]] = set()

    email = normalize_email(candidate.email)
    if email:
        keys.add(("email", email))

    phone = normalize_phone(candidate.phone)
    if phone:
        keys.add(("phone", phone))

    url = normalize_profile_url(candidate.profile_url)
    if url:
        keys.add(("profile_url", url))

    # Same id on the same platform is definitionally the same record.
    if candidate.source and candidate.source_candidate_id:
        keys.add(
            ("source_id", f"{candidate.source}:{candidate.source_candidate_id}")
        )

    # Same username on the same platform is the same account — e.g. one HN
    # user's comments in two months' "Who wants to be hired?" threads. Scoped
    # to the platform: the same handle elsewhere may be someone else.
    handle = _metadata_text(candidate.source_metadata or {}, "handle")
    if candidate.source and handle:
        keys.add(("source_handle", f"{candidate.source}:{handle.lower()}"))

    return keys


def weak_signature(candidate: SourcedCandidate) -> Optional[str]:
    """
    A corroborating signature: name + company + location.

    **Never sufficient to merge on its own.** Two people can share a name, an
    employer and a city. This is used only to report confidence, and to let a
    human review near-duplicates.
    """
    name = normalize_name(candidate.full_name)
    if not name:
        return None

    company = (candidate.current_company or "").strip().lower()
    location = (candidate.location or "").strip().lower()

    if not company and not location:
        return None

    return f"{name}|{company}|{location}"


# -----------------------------------------------------------------------------
# Deduplication
# -----------------------------------------------------------------------------


def deduplicate(
    candidates: Sequence[SourcedCandidate],
) -> List[DeduplicatedCandidate]:
    """
    Merge duplicate candidates across sources.

    Union-find over strong identifiers only. Records merge when they share an
    email, phone, profile URL, or platform id — transitively, so A~B and B~C
    puts all three together.
    """
    if not candidates:
        return []

    parent: Dict[int, int] = {i: i for i in range(len(candidates))}

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[max(ra, rb)] = min(ra, rb)

    # Index every strong key to the records carrying it.
    key_owners: Dict[Tuple[str, str], List[int]] = {}
    for index, candidate in enumerate(candidates):
        for key in strong_keys(candidate):
            key_owners.setdefault(key, []).append(index)

    matched_by: Dict[int, Set[str]] = {i: set() for i in range(len(candidates))}

    for key, owners in key_owners.items():
        if len(owners) < 2:
            continue
        first = owners[0]
        for other in owners[1:]:
            union(first, other)
            matched_by[first].add(key[0])
            matched_by[other].add(key[0])

    # Collect groups.
    groups: Dict[int, List[int]] = {}
    for index in range(len(candidates)):
        groups.setdefault(find(index), []).append(index)

    results: List[DeduplicatedCandidate] = []

    for members in groups.values():
        members.sort()
        merged, fields = _merge_group([candidates[i] for i in members])

        provenance = [
            CandidateProvenance.from_candidate(candidates[i]) for i in members
        ]

        results.append(
            DeduplicatedCandidate(
                candidate=merged,
                sources=provenance,
                duplicate_count=len(members) - 1,
                confidence=_confidence(fields, len(members)),
                matched_fields=sorted(fields),
            )
        )

    logger.info(
        "deduplication completed",
        extra={
            "input": len(candidates),
            "canonical": len(results),
            "merged": sum(1 for r in results if r.is_merged),
        },
    )
    return results


def _merge_group(
    group: Sequence[SourcedCandidate],
) -> Tuple[SourcedCandidate, Set[str]]:
    """
    Merge a group into one canonical record.

    Field-by-field, the first non-empty value wins, with providers considered in
    order. Scalar values are never averaged or concatenated — inventing a value
    that appears in no source would be fabrication. Lists (skills, education)
    are unioned, since each source genuinely knows part of the picture.
    """
    base = group[0]
    matched: Set[str] = set()

    if len(group) == 1:
        return base.model_copy(deep=True), matched

    merged = base.model_copy(deep=True)

    scalar_fields = [
        "full_name", "email", "phone", "location", "headline",
        "current_company", "current_designation", "total_experience",
        "work_authorization", "tax_term", "notice_period", "resume_text",
        "profile_url",
    ]

    for other in group[1:]:
        for field in scalar_fields:
            current = getattr(merged, field, None)
            incoming = getattr(other, field, None)

            if _is_empty(current) and not _is_empty(incoming):
                setattr(merged, field, incoming)
            elif (
                not _is_empty(current)
                and not _is_empty(incoming)
                and current == incoming
            ):
                matched.add(field)

        for field in ("skills", "education", "certifications"):
            merged_list = list(getattr(merged, field, []) or [])
            seen = {v.strip().lower() for v in merged_list if v}
            for value in getattr(other, field, []) or []:
                if value and value.strip().lower() not in seen:
                    seen.add(value.strip().lower())
                    merged_list.append(value)
            setattr(merged, field, merged_list)

    # Record every contributing source in the canonical record's metadata.
    merged.source_metadata = dict(merged.source_metadata or {})

    # Cross-platform identifiers (an HN handle, a GitHub URL) and the
    # candidate's stated relocation / remote answers follow the same
    # first-non-empty rule as the scalar fields, so a merge never drops them.
    for key in IDENTITY_METADATA_KEYS + STATED_PREFERENCE_METADATA_KEYS:
        if _is_empty(merged.source_metadata.get(key)):
            for other in group[1:]:
                incoming = (other.source_metadata or {}).get(key)
                if not _is_empty(incoming):
                    merged.source_metadata[key] = incoming
                    break

    merged.source_metadata["merged_from"] = [
        f"{c.source}:{c.source_candidate_id}" for c in group
    ]

    return merged, matched


def _is_empty(value) -> bool:
    if value is None:
        return True
    if isinstance(value, str):
        return not value.strip()
    return False


def _confidence(matched_fields: Set[str], group_size: int) -> float:
    """
    Confidence that a merge is correct.

    A singleton is trivially certain. A merge starts at 0.9 and rises with each
    independently corroborating field, because agreeing on both email and name
    is far stronger evidence than agreeing on email alone.
    """
    if group_size == 1:
        return 1.0
    return min(1.0, 0.9 + 0.02 * len(matched_fields))


def find_possible_duplicates(
    results: Sequence[DeduplicatedCandidate],
) -> List[Tuple[int, int]]:
    """
    Flag pairs that share a weak signature but were **not** merged.

    These are surfaced for human review rather than merged automatically. Two
    people can genuinely share a name, employer and city, and silently combining
    them would corrupt both records.
    """
    signatures: Dict[str, List[int]] = {}
    for index, result in enumerate(results):
        signature = weak_signature(result.candidate)
        if signature:
            signatures.setdefault(signature, []).append(index)

    pairs: List[Tuple[int, int]] = []
    for members in signatures.values():
        if len(members) < 2:
            continue
        for i in range(len(members)):
            for j in range(i + 1, len(members)):
                pairs.append((members[i], members[j]))
    return pairs
