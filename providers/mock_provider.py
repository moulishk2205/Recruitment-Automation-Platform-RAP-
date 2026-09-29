"""
Mock candidate source — **NOT A LIVE INTEGRATION**.

Exists so the sourcing pipeline (routing, ingestion, normalisation,
deduplication, matching, ranking) can be exercised and tested end to end without
authorised access to any job board.

Three safeguards keep it from ever being mistaken for real data:

1. ``NAME = "MOCK"`` and ``integration_state = "MOCK"`` — visible in
   ``/health`` and on every result's provenance.
2. Every generated candidate's ``source_metadata`` carries
   ``{"synthetic": true}``.
3. It is only reachable when ``mock`` appears in
   ``SOURCING_ENABLED_PROVIDERS``, which production must not set.

Candidates are derived deterministically from the search strategy, so the same
strategy yields the same people and tests are reproducible.
"""

from __future__ import annotations

import hashlib
from typing import List

from core.search_strategy import SearchStrategy
from providers.base import CandidateSource, SourcedCandidate

# Fictional names. Chosen to be obviously synthetic and drawn from a range of
# origins so no test inadvertently encodes a demographic assumption.
_FIRST_NAMES = [
    "Avery", "Jordan", "Priya", "Chen", "Fatima", "Diego",
    "Nkechi", "Yuki", "Omar", "Sofia", "Ravi", "Elena",
]
_LAST_NAMES = [
    "Sample", "Testcase", "Fixture", "Placeholder", "Demo", "Example",
]
_COMPANIES = [
    "Example Systems", "Sample Technologies", "Fixture Labs",
    "Placeholder Industries", "Demo Solutions",
]


class MockCandidateSource(CandidateSource):
    """Deterministic synthetic candidate generator."""

    NAME = "MOCK"
    REQUIRES_CREDENTIALS = False

    def __init__(self, count: int = 5) -> None:
        self.count = count

    @property
    def configured(self) -> bool:
        return True

    async def search(self, strategy: SearchStrategy) -> List[SourcedCandidate]:
        """
        Generate synthetic candidates spanning the decision space.

        Deliberately produces strong, moderate and weak matches so downstream
        matching and ranking have something to discriminate between — a pool of
        uniformly perfect candidates would let a broken ranker look correct.
        """
        if not strategy.is_searchable():
            return []

        seed = self._seed(strategy)
        limit = min(self.count, strategy.max_results_per_provider)
        mandatory = list(strategy.mandatory_skills)
        preferred = list(strategy.preferred_skills)
        title = strategy.job_titles[0] if strategy.job_titles else "Engineer"
        location = strategy.locations[0] if strategy.locations else "Remote"

        candidates: List[SourcedCandidate] = []

        for index in range(limit):
            bucket = index % 3  # 0 strong, 1 moderate, 2 weak

            if bucket == 0:
                skills = mandatory + preferred[:1]
                experience = (strategy.min_experience_years or 3) + 2
            elif bucket == 1:
                skills = mandatory[: max(1, len(mandatory) - 1)]
                experience = (strategy.min_experience_years or 3)
            else:
                skills = mandatory[:1] if mandatory else ["General"]
                experience = max(0.0, (strategy.min_experience_years or 3) - 2)

            first = _FIRST_NAMES[(seed + index) % len(_FIRST_NAMES)]
            last = _LAST_NAMES[(seed + index) % len(_LAST_NAMES)]
            company = _COMPANIES[(seed + index) % len(_COMPANIES)]
            identifier = f"mock-{seed}-{index}"

            candidates.append(
                SourcedCandidate(
                    source=self.NAME,
                    source_candidate_id=identifier,
                    # example.com is IANA-reserved and can never resolve to a
                    # real person or site.
                    profile_url=f"https://example.com/mock/{identifier}",
                    source_metadata={
                        "synthetic": True,
                        "warning": "MOCK PROVIDER — not a real candidate.",
                        "match_bucket": ["strong", "moderate", "weak"][bucket],
                    },
                    full_name=f"{first} {last}",
                    email=f"{first.lower()}.{last.lower()}.{index}@example.com",
                    phone=f"+1 555 01{index:02d}",
                    location=location,
                    headline=f"{title} at {company}",
                    current_company=company,
                    current_designation=title,
                    total_experience=float(experience),
                    skills=skills,
                    education=["B.E Computer Science"],
                    certifications=[],
                    work_authorization=(
                        strategy.work_authorizations[0]
                        if strategy.work_authorizations
                        else None
                    ),
                    tax_term=strategy.tax_terms[0] if strategy.tax_terms else None,
                    notice_period="30 Days",
                    resume_text=self._resume_text(
                        f"{first} {last}", title, company, experience, skills
                    ),
                )
            )

        return candidates

    @staticmethod
    def _seed(strategy: SearchStrategy) -> int:
        """Stable seed from the strategy, so results are reproducible."""
        basis = "|".join(
            [
                "|".join(strategy.job_titles),
                "|".join(sorted(strategy.mandatory_skills)),
                "|".join(strategy.locations),
            ]
        )
        digest = hashlib.sha256(basis.encode("utf-8")).hexdigest()
        return int(digest[:8], 16) % 997

    @staticmethod
    def _resume_text(
        name: str, title: str, company: str, experience: float, skills: List[str]
    ) -> str:
        return (
            f"{name}\n"
            f"{title} at {company}\n\n"
            f"SYNTHETIC TEST DATA — generated by the RAP mock provider.\n\n"
            f"Experience: {experience} years\n"
            f"Skills: {', '.join(skills)}\n"
            f"Education: B.E Computer Science\n"
        )
