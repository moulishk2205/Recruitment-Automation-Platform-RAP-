"""
Candidate enrichment.

Enrichment here means **normalising and deriving from data the caller already
holds**: canonicalising skill names, composing a headline from role and company.

It explicitly does **not** mean fetching the page behind ``profileUrl``.
Retrieving a third-party profile requires authorised API access; doing it by
scraping would violate the platforms' terms and is outside this service's remit.
The URL is retained as provenance only.

Deterministic — normalisation is a dictionary lookup, so it costs nothing, never
fails, and cannot invent a skill the candidate never claimed.
"""

from __future__ import annotations

from typing import List, Optional

from api.contracts import EnrichCandidateResult
from core.meta import DETERMINISTIC, build_meta
from shared.logger import get_logger
from shared.schemas import ResumeSchema

logger = get_logger(__name__)


class EnrichmentService:
    """Normalise and derive candidate profile fields."""

    def __init__(self, normalizer: Optional[object] = None) -> None:
        if normalizer is None:
            from shared.skill_normalizer import SkillNormalizer

            normalizer = SkillNormalizer()
        self.normalizer = normalizer

    def enrich(
        self,
        candidate: ResumeSchema,
        profile_url: Optional[str] = None,
    ) -> EnrichCandidateResult:
        """Return normalised skills, a derived headline, and location."""
        skills = self._normalise_skills(candidate.skills or [])

        logger.info(
            "candidate enriched",
            extra={
                "input_skills": len(candidate.skills or []),
                "normalised_skills": len(skills),
                "profile_url_supplied": bool(profile_url),
            },
        )

        return EnrichCandidateResult(
            skills=skills or None,
            headline=self._headline(candidate),
            location=candidate.location,
            meta=build_meta(DETERMINISTIC),
        )

    def _normalise_skills(self, skills: List[str]) -> List[str]:
        """
        Canonicalise skills, dropping duplicates that differ only in spelling.

        "React.js", "ReactJS" and "React JS" all collapse to one entry, so a
        candidate is not credited three times for one skill — which would
        otherwise inflate their match score against a requirement listing React.
        """
        seen = set()
        result: List[str] = []

        for skill in skills:
            if not skill or not skill.strip():
                continue

            normalised = self._normalise_one(skill)
            key = normalised.lower()
            if key not in seen:
                seen.add(key)
                result.append(normalised)

        return result

    def _normalise_one(self, skill: str) -> str:
        """Apply the shared normaliser, tolerating either method name."""
        for method in ("normalize", "normalize_skill"):
            fn = getattr(self.normalizer, method, None)
            if callable(fn):
                try:
                    value = fn(skill)
                    if value:
                        return str(value)
                except Exception:  # noqa: BLE001
                    break
        return skill.strip()

    @staticmethod
    def _headline(candidate: ResumeSchema) -> Optional[str]:
        """
        Compose a headline from stated facts only.

        Never editorialises ("results-driven", "top-tier") — that would be an
        unevidenced claim about a real person, presented to a recruiter as if it
        had been extracted from their resume.
        """
        parts: List[str] = []
        if candidate.current_designation:
            parts.append(candidate.current_designation)
        if candidate.current_company:
            parts.append(f"at {candidate.current_company}")

        if not parts:
            return None
        return " ".join(parts)
