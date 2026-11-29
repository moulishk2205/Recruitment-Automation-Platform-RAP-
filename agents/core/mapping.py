"""
Translation between the backend's wire contracts and the AI layer's internal
schemas.

Two vocabularies meet here, and they do not line up:

======================  =========================================
Backend (TypeScript)    AI layer (Pydantic)
======================  =========================================
``title``               ``job_title``
``skills`` (one list)   ``mandatory_skills`` + ``preferred_skills``
``minExperienceYears``  ``experience_min``
``workAuthorizations``  ``work_authorizations``
``taxTerms``            ``tax_terms``
``experienceYears``     ``total_experience``
======================  =========================================

Keeping every conversion in this one module means a backend contract change has
exactly one place to be absorbed, and route handlers stay free of field
juggling. Anything that crosses the wire passes through here.
"""

from __future__ import annotations

from typing import List, Optional

from api.contracts import (
    CandidateContext,
    ParseRequirementResult,
    ParseResumeResult,
    RequirementContext,
)
from core.enums import normalize_tax_terms, normalize_work_authorizations
from core.meta import build_meta
from shared.schemas import RequirementSchema, ResumeSchema


# =============================================================================
# Backend -> AI
# =============================================================================


def requirement_context_to_schema(ctx: RequirementContext) -> RequirementSchema:
    """
    Convert inline backend requirement context into the internal schema.

    The backend keeps a single flat ``skills`` list; the AI layer distinguishes
    mandatory from preferred. With no signal to split on, every supplied skill
    is treated as **mandatory** — the conservative reading. Treating a genuinely
    required skill as merely preferred would inflate the match score of a
    candidate who does not have it.
    """
    return RequirementSchema(
        job_title=ctx.title,
        location=ctx.location,
        employment_type=ctx.employment_type,
        work_mode="Remote" if ctx.remote else None,
        experience_min=ctx.min_experience_years,
        mandatory_skills=list(ctx.skills or []),
        preferred_skills=[],
        salary_min=ctx.rate_min,
        salary_max=ctx.rate_max,
        currency=ctx.currency,
        responsibilities=[ctx.description] if ctx.description else [],
        work_authorizations=normalize_work_authorizations(
            ctx.work_authorizations_allowed
        ),
        tax_terms=normalize_tax_terms(ctx.tax_terms_allowed),
    )


def candidate_context_to_schema(ctx: CandidateContext) -> ResumeSchema:
    """Convert inline backend candidate context into the internal schema."""
    return ResumeSchema(
        full_name=ctx.full_name,
        email=ctx.email,
        phone=ctx.phone,
        location=ctx.location,
        total_experience=ctx.total_experience_years,
        current_company=ctx.current_company,
        current_designation=ctx.current_designation,
        notice_period=ctx.notice_period,
        expected_salary=ctx.expected_salary,
        salary_currency=ctx.salary_currency,
        skills=list(ctx.skills or []),
        education=list(ctx.education or []),
        certifications=list(ctx.certifications or []),
    )


# =============================================================================
# AI -> Backend
# =============================================================================


def merge_skills(requirement: RequirementSchema) -> List[str]:
    """
    Flatten mandatory + preferred skills into the backend's single list.

    Mandatory skills lead, order is otherwise preserved, and comparison is
    case-insensitive so "React" and "react" do not both survive. The original
    casing of the first occurrence is kept — it is what a recruiter sees.
    """
    merged: List[str] = []
    seen = set()
    for skill in list(requirement.mandatory_skills) + list(
        requirement.preferred_skills
    ):
        if not skill:
            continue
        key = skill.strip().lower()
        if key and key not in seen:
            seen.add(key)
            merged.append(skill.strip())
    return merged


def requirement_to_parse_result(
    requirement: RequirementSchema,
    *,
    model: Optional[str] = None,
) -> ParseRequirementResult:
    """
    Project the internal requirement onto the backend's
    ``ParseRequirementResult``.

    The original five fields plus optional ones the recruiter's JD form uses to
    pre-fill (location, work mode, employment type, skill tiers, pay band).
    Everything is passed through as extracted; responsibilities and soft skills
    stay internal.

    ``workAuthorizations``/``taxTerms`` are sent as ``None`` rather than ``[]``
    when nothing was extracted. The distinction is meaningful: an empty list
    reads as "no authorization is permitted", which would wrongly exclude every
    candidate, whereas null reads as "the JD placed no restriction".
    """
    work_auth = normalize_work_authorizations(requirement.work_authorizations)
    tax_terms = normalize_tax_terms(requirement.tax_terms)

    return ParseRequirementResult(
        title=requirement.job_title,
        skills=merge_skills(requirement),
        min_experience_years=requirement.experience_min,
        work_authorizations=work_auth or None,
        tax_terms=tax_terms or None,
        max_experience_years=requirement.experience_max,
        location=requirement.location,
        work_mode=requirement.work_mode,
        employment_type=requirement.employment_type,
        mandatory_skills=list(requirement.mandatory_skills),
        preferred_skills=list(requirement.preferred_skills),
        education=list(requirement.education),
        certifications=list(requirement.certifications),
        salary_min=requirement.salary_min,
        salary_max=requirement.salary_max,
        currency=requirement.currency,
        meta=build_meta(model or ""),
    )


def resume_to_parse_result(
    resume: ResumeSchema,
    *,
    model: Optional[str] = None,
) -> ParseResumeResult:
    """
    Project the internal resume onto the backend's ``ParseResumeResult``.

    The summary is composed from extracted facts only. It never characterises
    the candidate ("strong communicator", "great fit") — that would be an
    unevidenced judgement about a real person appearing in a recruiter's UI as
    though it were parsed from their resume.
    """
    return ParseResumeResult(
        skills=list(resume.skills or []),
        experience_years=resume.total_experience,
        summary=_build_resume_summary(resume),
        meta=build_meta(model or ""),
    )


def _build_resume_summary(resume: ResumeSchema) -> Optional[str]:
    """Compose a factual one-line summary, or None if nothing is known."""
    parts: List[str] = []

    if resume.current_designation:
        parts.append(resume.current_designation)
    if resume.current_company:
        parts.append(f"at {resume.current_company}")
    if resume.total_experience is not None:
        years = resume.total_experience
        rendered = int(years) if float(years).is_integer() else years
        parts.append(f"with {rendered} years of experience")
    if resume.location:
        parts.append(f"based in {resume.location}")

    if not parts:
        return None

    return " ".join(parts).strip().capitalize() + "."
