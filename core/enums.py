"""
Domain vocabulary, mirrored from the RAP backend.

Source of truth: ``RAP_Backend/packages/shared/src/enums/recruitment.enums.ts``.
These values cross the wire, so they must match the backend's string values
**exactly** — a mismatch is rejected by the backend's validation pipe.

Domain note
-----------
RAP is a **US IT staffing** platform. Work authorization (visa category) and tax
term are first-class compliance concepts here, governed by the backend's
business rules 2, 11 and 12. The AI layer must extract and reason about them.

This matters because the AI repository was originally written against Indian
recruitment conventions — notice period in days, salary in LPA, Indian
locations — and extracted no visa or tax information at all. Both vocabularies
are supported: the US fields drive the backend contract, and notice period is
retained because it remains a genuine screening signal.
"""

from __future__ import annotations

from enum import Enum
from typing import List, Optional


class _StrEnum(str, Enum):
    """
    String enum (``enum.StrEnum`` is 3.11+; this project targets Python 3.9).

    Subclassing ``str`` means members serialise to their value automatically.
    """

    @classmethod
    def values(cls) -> List[str]:
        return [member.value for member in cls]

    @classmethod
    def coerce(cls, raw: Optional[str]) -> Optional["_StrEnum"]:
        """
        Best-effort mapping of free text onto a member.

        Returns ``None`` rather than guessing when there is no confident match —
        a wrong visa category is far worse than an absent one.
        """
        if not raw:
            return None
        candidate = str(raw).strip().upper().replace("-", "_").replace(" ", "_")
        for member in cls:
            if member.value.upper() == candidate or member.name == candidate:
                return member
        return None


class EmploymentType(_StrEnum):
    W2 = "W2"
    C2C = "C2C"
    TEMP_1099 = "TEMP_1099"
    FULL_TIME = "FULL_TIME"
    CONTRACT = "CONTRACT"


class TaxTerm(_StrEnum):
    """Tax term for compliance eligibility (BRD §6.1)."""

    W2 = "W2"
    C2C = "C2C"
    TEMP_1099 = "TEMP_1099"


class WorkAuthorization(_StrEnum):
    """Visa / work-authorization category."""

    US_CITIZEN = "US_CITIZEN"
    GREEN_CARD = "GREEN_CARD"
    GC_EAD = "GC_EAD"
    H1B = "H1B"
    H4_EAD = "H4_EAD"
    L1 = "L1"
    F1_OPT = "F1_OPT"
    F1_CPT = "F1_CPT"
    TN = "TN"
    OTHER = "OTHER"


class Priority(_StrEnum):
    LOW = "LOW"
    MEDIUM = "MEDIUM"
    HIGH = "HIGH"
    CRITICAL = "CRITICAL"


class CandidateSourceName(_StrEnum):
    """Candidate provenance. Mirrors the backend's ``CandidateSource``."""

    LINKEDIN = "LINKEDIN"
    DICE = "DICE"
    MONSTER = "MONSTER"
    INTERNAL = "INTERNAL"
    REFERRAL = "REFERRAL"
    DIRECT = "DIRECT"


class CommunicationChannel(_StrEnum):
    """Matches the backend's ``'EMAIL' | 'SMS'`` union."""

    EMAIL = "EMAIL"
    SMS = "SMS"


# -----------------------------------------------------------------------------
# Free-text normalisation
# -----------------------------------------------------------------------------
#
# Job descriptions never use canonical enum values. These aliases map the phrases
# that actually appear in US IT staffing JDs onto the backend vocabulary.
#
# Conservative by design: only unambiguous phrases are mapped. Anything else
# yields no value, which the compliance engine treats as "unknown" rather than
# silently asserting a candidate's visa status.

_WORK_AUTH_ALIASES = {
    "us citizen": WorkAuthorization.US_CITIZEN,
    "usc": WorkAuthorization.US_CITIZEN,
    "citizen": WorkAuthorization.US_CITIZEN,
    "green card": WorkAuthorization.GREEN_CARD,
    "greencard": WorkAuthorization.GREEN_CARD,
    "gc": WorkAuthorization.GREEN_CARD,
    "permanent resident": WorkAuthorization.GREEN_CARD,
    "gc ead": WorkAuthorization.GC_EAD,
    "gcead": WorkAuthorization.GC_EAD,
    "h1b": WorkAuthorization.H1B,
    "h-1b": WorkAuthorization.H1B,
    "h1": WorkAuthorization.H1B,
    "h4 ead": WorkAuthorization.H4_EAD,
    "h4ead": WorkAuthorization.H4_EAD,
    "h4": WorkAuthorization.H4_EAD,
    "l1": WorkAuthorization.L1,
    "l-1": WorkAuthorization.L1,
    "l2": WorkAuthorization.OTHER,
    "opt": WorkAuthorization.F1_OPT,
    "f1 opt": WorkAuthorization.F1_OPT,
    "cpt": WorkAuthorization.F1_CPT,
    "f1 cpt": WorkAuthorization.F1_CPT,
    "tn": WorkAuthorization.TN,
    "tn visa": WorkAuthorization.TN,
}

_TAX_TERM_ALIASES = {
    "w2": TaxTerm.W2,
    "w-2": TaxTerm.W2,
    "c2c": TaxTerm.C2C,
    "c2h": TaxTerm.C2C,
    "corp to corp": TaxTerm.C2C,
    "corp-to-corp": TaxTerm.C2C,
    "corp 2 corp": TaxTerm.C2C,
    "1099": TaxTerm.TEMP_1099,
    "temp 1099": TaxTerm.TEMP_1099,
    "w2 contract": TaxTerm.W2,
}


def _normalise(raw: str) -> str:
    cleaned = str(raw).strip().lower()
    for char in ("_", "-", "/", ".", ","):
        cleaned = cleaned.replace(char, " ")
    return " ".join(cleaned.split())


# The alias tables above are written the way humans write these terms ("h-1b",
# "corp-to-corp"). Lookups happen on _normalise()d input, which strips the
# punctuation — so "h-1b" becomes "h 1b" and would never match a raw "h-1b" key.
# Normalising the keys once at import keeps both sides in the same space.
_WORK_AUTH_LOOKUP = {
    _normalise(key): value for key, value in _WORK_AUTH_ALIASES.items()
}
_TAX_TERM_LOOKUP = {
    _normalise(key): value for key, value in _TAX_TERM_ALIASES.items()
}


def normalize_work_authorization(raw: Optional[str]) -> Optional[WorkAuthorization]:
    """Map free text onto a ``WorkAuthorization``, or ``None`` if unclear."""
    if not raw:
        return None
    key = _normalise(raw)
    if key in _WORK_AUTH_LOOKUP:
        return _WORK_AUTH_LOOKUP[key]
    return WorkAuthorization.coerce(raw)


def normalize_tax_term(raw: Optional[str]) -> Optional[TaxTerm]:
    """Map free text onto a ``TaxTerm``, or ``None`` if unclear."""
    if not raw:
        return None
    key = _normalise(raw)
    if key in _TAX_TERM_LOOKUP:
        return _TAX_TERM_LOOKUP[key]
    return TaxTerm.coerce(raw)


def normalize_work_authorizations(values: Optional[List[str]]) -> List[str]:
    """Normalise a list, dropping unrecognised entries and preserving order."""
    if not values:
        return []
    seen = set()
    result: List[str] = []
    for value in values:
        mapped = normalize_work_authorization(value)
        if mapped is not None and mapped.value not in seen:
            seen.add(mapped.value)
            result.append(mapped.value)
    return result


def normalize_tax_terms(values: Optional[List[str]]) -> List[str]:
    """Normalise a list, dropping unrecognised entries and preserving order."""
    if not values:
        return []
    seen = set()
    result: List[str] = []
    for value in values:
        mapped = normalize_tax_term(value)
        if mapped is not None and mapped.value not in seen:
            seen.add(mapped.value)
            result.append(mapped.value)
    return result
