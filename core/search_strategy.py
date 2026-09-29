"""
Search strategy — the provider-agnostic sourcing plan.

A ``SearchStrategy`` is what the Requirement and Sourcing agents produce and what
every provider adapter consumes. It is deliberately **source-independent**: it
describes *what* to look for, never *how* a particular job board expresses it.
Each adapter translates it into its own query language.

That separation is what makes adding a provider cheap. Without it, every new
board would need its own path back through requirement parsing.
"""

from __future__ import annotations

from typing import List, Optional

from pydantic import BaseModel, Field

from core.boolean_search import build_boolean_query
from shared.schemas import RequirementSchema


class SearchStrategy(BaseModel):
    """A provider-agnostic plan for finding candidates."""

    # ---- Identity -----------------------------------------------------------
    requirement_id: Optional[str] = None

    # ---- What to search for -------------------------------------------------
    job_titles: List[str] = Field(
        default_factory=list, description="Primary title plus variations."
    )
    mandatory_skills: List[str] = Field(default_factory=list)
    preferred_skills: List[str] = Field(default_factory=list)

    # ---- Filters ------------------------------------------------------------
    locations: List[str] = Field(default_factory=list)
    remote_acceptable: bool = False
    min_experience_years: Optional[float] = None
    max_experience_years: Optional[float] = None

    # US IT staffing filters, using the backend's exact enum values.
    work_authorizations: List[str] = Field(default_factory=list)
    tax_terms: List[str] = Field(default_factory=list)
    employment_types: List[str] = Field(default_factory=list)

    # ---- Query --------------------------------------------------------------
    boolean_query: str = ""
    keywords: List[str] = Field(default_factory=list)
    exclusions: List[str] = Field(default_factory=list)

    # ---- Execution controls -------------------------------------------------
    max_results_per_provider: int = Field(default=50, ge=1, le=500)

    def is_searchable(self) -> bool:
        """
        True when there is enough signal to run a meaningful search.

        A strategy with no title and no skills would match the entire board.
        Returning everything is worse than returning nothing: it reads as a
        successful search while burying the recruiter in noise.
        """
        return bool(self.job_titles or self.mandatory_skills or self.keywords)


def build_search_strategy(
    requirement: RequirementSchema,
    requirement_id: Optional[str] = None,
    max_results_per_provider: int = 50,
) -> SearchStrategy:
    """
    Derive a search strategy from a parsed requirement.

    Deterministic: the same requirement always yields the same strategy, so a
    sourcing run can be reproduced and explained.
    """
    from core.boolean_search import _TITLE_VARIANTS  # noqa: PLC0415

    titles: List[str] = []
    if requirement.job_title:
        primary = requirement.job_title.strip()
        titles.append(primary)

        lowered = primary.lower()
        for root, alternatives in _TITLE_VARIANTS.items():
            if root in lowered:
                for alternative in alternatives:
                    variant = lowered.replace(root, alternative).title()
                    if variant.lower() != lowered:
                        titles.append(variant)

    locations: List[str] = []
    if requirement.location:
        locations.append(requirement.location.strip())

    remote = bool(
        requirement.work_mode and "remote" in requirement.work_mode.lower()
    )

    return SearchStrategy(
        requirement_id=requirement_id,
        job_titles=titles,
        mandatory_skills=list(requirement.mandatory_skills or []),
        preferred_skills=list(requirement.preferred_skills or []),
        locations=locations,
        remote_acceptable=remote,
        min_experience_years=requirement.experience_min,
        max_experience_years=requirement.experience_max,
        work_authorizations=list(requirement.work_authorizations or []),
        tax_terms=list(requirement.tax_terms or []),
        employment_types=(
            [requirement.employment_type] if requirement.employment_type else []
        ),
        boolean_query=build_boolean_query(requirement),
        keywords=list(requirement.mandatory_skills or []),
        exclusions=["training", "coaching institute", "bootcamp"],
        max_results_per_provider=max_results_per_provider,
    )
