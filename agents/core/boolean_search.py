"""
Boolean search-string generation.

Produces the portal-agnostic boolean query recruiters paste into job boards, and
which sourcing provider adapters translate into provider-specific requests.

Deterministic by design
-----------------------
This is pure string construction from already-extracted requirement fields. No
LLM is involved, which means the same requirement always yields the same query
— a recruiter can re-run a search tomorrow and get the same result set, and a
query that returns nothing can be debugged by reading it rather than by
re-rolling a generation.

The backend already has its own minimal fallback
(``services/sourcing/src/sourcing.service.ts``) for when this service is
unreachable. This implementation is the richer one: it expands skill synonyms
and title variations, which is what actually moves recall on a job board.
"""

from __future__ import annotations

from typing import Dict, List, Optional

from shared.schemas import RequirementSchema

# Synonyms that materially change recall on job boards. Deliberately small and
# hand-curated: a wrong expansion silently pollutes the candidate pool, which is
# far more expensive to undo than a slightly narrow search.
_SKILL_SYNONYMS: Dict[str, List[str]] = {
    "javascript": ["js", "ecmascript"],
    "typescript": ["ts"],
    "react": ["reactjs", "react.js"],
    "angular": ["angularjs"],
    "vue": ["vuejs", "vue.js"],
    "node": ["nodejs", "node.js"],
    "python": ["py"],
    "java": [],  # NOT "javascript" — the classic false-positive.
    "spring boot": ["springboot", "spring-boot"],
    "postgresql": ["postgres", "psql"],
    "mongodb": ["mongo"],
    "kubernetes": ["k8s"],
    "aws": ["amazon web services"],
    "azure": ["microsoft azure"],
    "gcp": ["google cloud", "google cloud platform"],
    "ci/cd": ["cicd", "continuous integration"],
    "machine learning": ["ml"],
    "microservices": ["micro services", "micro-services"],
    ".net": ["dotnet", "dot net"],
    "c#": ["csharp", "c sharp"],
}

# Common seniority/title variants, used to widen a title match.
_TITLE_VARIANTS: Dict[str, List[str]] = {
    "developer": ["engineer", "programmer"],
    "engineer": ["developer"],
    "architect": ["lead engineer", "principal engineer"],
    "analyst": ["consultant"],
    "administrator": ["admin", "engineer"],
}

# Terms that reliably indicate a non-candidate result (staffing spam, training
# outfits). Excluded to keep the pool clean.
_DEFAULT_EXCLUSIONS = ["training", "coaching institute", "bootcamp"]


def _quote(term: str) -> str:
    """Quote a term when it contains whitespace, so it matches as a phrase."""
    cleaned = term.strip()
    if not cleaned:
        return ""
    return f'"{cleaned}"' if " " in cleaned else cleaned


def _expand_skill(skill: str) -> List[str]:
    """Return a skill plus its curated synonyms."""
    base = skill.strip()
    if not base:
        return []
    variants = [base]
    variants.extend(_SKILL_SYNONYMS.get(base.lower(), []))
    return variants


def _or_group(terms: List[str]) -> str:
    """Render an OR group, parenthesised only when it holds more than one term."""
    rendered = [_quote(t) for t in terms if t and t.strip()]
    rendered = [r for r in rendered if r]
    if not rendered:
        return ""
    if len(rendered) == 1:
        return rendered[0]
    return "(" + " OR ".join(rendered) + ")"


def build_title_group(title: Optional[str]) -> str:
    """Build the title clause, widened with common seniority variants."""
    if not title or not title.strip():
        return ""

    cleaned = title.strip()
    variants = [cleaned]

    lowered = cleaned.lower()
    for root, alternatives in _TITLE_VARIANTS.items():
        if root in lowered:
            for alternative in alternatives:
                # Swap the root word, preserving the rest of the title.
                variants.append(lowered.replace(root, alternative).title())

    seen = set()
    unique = []
    for variant in variants:
        key = variant.lower()
        if key not in seen:
            seen.add(key)
            unique.append(variant)

    return _or_group(unique)


def build_boolean_query(requirement: RequirementSchema) -> str:
    """
    Build a boolean search string from a requirement.

    Structure::

        (title variants)
        AND (mandatory skill OR synonyms)      <- one AND group per skill
        AND (preferred OR preferred OR ...)    <- single optional group
        AND (work authorization OR ...)
        NOT (exclusions)

    Mandatory skills are ANDed **individually** — a candidate must have each one
    — while preferred skills form a single OR group, since any of them adds
    value but none is required.
    """
    clauses: List[str] = []

    title_group = build_title_group(requirement.job_title)
    if title_group:
        clauses.append(title_group)

    # Each mandatory skill is its own AND'd requirement.
    for skill in requirement.mandatory_skills or []:
        group = _or_group(_expand_skill(skill))
        if group:
            clauses.append(group)

    # Preferred skills: any one is a bonus, none is required.
    preferred_terms: List[str] = []
    for skill in requirement.preferred_skills or []:
        preferred_terms.extend(_expand_skill(skill))
    preferred_group = _or_group(preferred_terms)
    if preferred_group:
        clauses.append(preferred_group)

    # Work authorization, when the requirement restricts it.
    if requirement.work_authorizations:
        readable = [
            value.replace("_", " ").title() for value in requirement.work_authorizations
        ]
        auth_group = _or_group(readable)
        if auth_group:
            clauses.append(auth_group)

    if not clauses:
        # Nothing to search on. An empty string is honest; a wildcard would
        # return the entire board and read as a successful search.
        return ""

    query = " AND ".join(clauses)

    exclusions = _or_group(_DEFAULT_EXCLUSIONS)
    if exclusions:
        query = f"{query} NOT {exclusions}"

    return query
