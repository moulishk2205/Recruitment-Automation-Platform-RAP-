"""
Wire contracts for the RAP AI Service.

These models are a field-for-field mirror of the TypeScript interfaces the RAP
backend already ships in::

    RAP_Backend/packages/integrations/src/ai/ai-service.contracts.ts

The backend is the source of truth. **Do not rename, reorder or "improve" these
fields.** Any divergence silently breaks the integration, because the backend
deserialises the response straight into those interfaces.

JSON is camelCase on the wire (TypeScript convention) and snake_case in Python.
That translation is handled by ``to_camel`` aliasing, so Python code stays
idiomatic while the wire format stays exactly what the backend expects.

The ID-resolution problem
-------------------------
Three of the backend's inputs carry only identifiers — ``matchCandidates``
(requirementId + candidateIds), ``generateBooleanSearch`` (requirementId) and
``evaluateComplianceRisk`` (candidateId + requirementId). The AI service has no
database access and, by design (§24), must never grow one: the backend is the
system of record.

The resolution is **additive optional context**. Each such request accepts an
optional inline payload (``requirement``, ``candidates``, ``candidate``)
alongside the identifiers. This:

* keeps the existing backend call sites valid — nothing becomes required;
* lets the backend supply context in one round trip, no callback needed;
* avoids a circular AI -> backend dependency and the auth complexity it brings.

This mirrors the precedent the backend itself set for sourcing, where it
deliberately dispatches the full requirement context rather than an id::

    // Dispatch the FULL JD context to agents/ (never just "Java Developer").
    RAP_Backend/services/sourcing/src/ai-sourcing/ai-sourcing.service.ts

When identifiers arrive with no resolvable context, the service returns a
structured ``CONTEXT_REQUIRED`` error (HTTP 422). It never guesses, and it never
fabricates a candidate, score or requirement.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel


class WireModel(BaseModel):
    """Base for every wire model: camelCase JSON, snake_case Python."""

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        # Reject unknown fields on the way in so backend/AI contract drift is
        # caught immediately rather than silently ignored.
        extra="forbid",
    )


# =============================================================================
# Shared
# =============================================================================


class AiResultMeta(WireModel):
    """
    Provenance stamped on every AI result (backend: ``AiResultMeta``).

    Required by the charter's auditability rule: a recruiter must always be able
    to see which model and version produced a recommendation.
    """

    model: str = Field(description="Model identifier that produced this result.")
    version: str = Field(description="AI service version.")
    generated_at: str = Field(description="ISO-8601 UTC timestamp.")
    correlation_id: Optional[str] = Field(
        default=None, description="Propagated from the backend's x-request-id."
    )


# -----------------------------------------------------------------------------
# Optional inline context (additive; see module docstring)
# -----------------------------------------------------------------------------


class RequirementContext(WireModel):
    """
    Inline requirement context, shaped to the backend's ``Requirement`` entity
    (RAP_Backend/services/employer/src/requirements/domain/requirement.entity.ts).

    Every field is optional: callers send what they have. ``description`` is the
    full job description and is what the requirement agent reasons over.
    """

    id: Optional[str] = None
    reference: Optional[str] = None
    title: Optional[str] = None
    client_name: Optional[str] = None
    location: Optional[str] = None
    remote: Optional[bool] = None
    employment_type: Optional[str] = None
    priority: Optional[str] = None
    openings: Optional[int] = None
    min_experience_years: Optional[float] = None
    skills: List[str] = Field(default_factory=list)
    rate_min: Optional[float] = None
    rate_max: Optional[float] = None
    currency: Optional[str] = None
    description: Optional[str] = None
    work_authorizations_allowed: List[str] = Field(default_factory=list)
    tax_terms_allowed: List[str] = Field(default_factory=list)


class CandidateContext(WireModel):
    """
    Inline candidate context. ``resume_text`` is what the resume agent parses;
    the structured fields are used directly when already known to the backend.
    """

    id: Optional[str] = None
    full_name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    location: Optional[str] = None
    headline: Optional[str] = None
    total_experience_years: Optional[float] = None
    current_company: Optional[str] = None
    current_designation: Optional[str] = None
    notice_period: Optional[str] = None
    expected_salary: Optional[float] = None
    salary_currency: Optional[str] = None
    skills: List[str] = Field(default_factory=list)
    education: List[str] = Field(default_factory=list)
    certifications: List[str] = Field(default_factory=list)
    #: Where RAP first found this person (e.g. HACKER_NEWS) and the page it
    #: came from, so a talent-pool match keeps its original provenance.
    original_source: Optional[str] = None
    source_url: Optional[str] = None
    resume_text: Optional[str] = Field(
        default=None, description="Raw resume text for parsing."
    )


# =============================================================================
# v1/parse-requirement
# =============================================================================


class ParseRequirementInput(WireModel):
    """Backend: ``ParseRequirementInput``."""

    raw_text: str = Field(description="The raw job description text.")
    requirement_id: Optional[str] = None


class ParseRequirementResult(WireModel):
    """
    Backend: ``ParseRequirementResult``.

    The first five fields are the original contract. The rest are optional
    additions the recruiter's "paste a JD" form uses to pre-fill itself; each is
    null (or empty) when the JD does not state it, never a guess.
    """

    title: Optional[str] = None
    skills: List[str] = Field(default_factory=list)
    min_experience_years: Optional[float] = None
    work_authorizations: Optional[List[str]] = None
    tax_terms: Optional[List[str]] = None

    max_experience_years: Optional[float] = None
    location: Optional[str] = None
    #: As written in the JD, e.g. "Remote", "Hybrid", "On-site".
    work_mode: Optional[str] = None
    #: As written in the JD, e.g. "Full-time", "Contract".
    employment_type: Optional[str] = None
    mandatory_skills: List[str] = Field(default_factory=list)
    preferred_skills: List[str] = Field(default_factory=list)
    education: List[str] = Field(default_factory=list)
    certifications: List[str] = Field(default_factory=list)
    #: Pay band exactly as extracted; no hourly/annual conversion is applied.
    salary_min: Optional[float] = None
    salary_max: Optional[float] = None
    currency: Optional[str] = None

    meta: AiResultMeta


# =============================================================================
# v1/parse-resume
# =============================================================================


class ParseResumeInput(WireModel):
    """
    Backend: ``ParseResumeInput``.

    ``documentRef`` is a storage reference owned by the backend
    (packages/integrations/src/storage). The AI service cannot dereference it,
    so ``rawText`` is the additive escape hatch — supply either the already
    extracted text, or the text plus the ref for traceability.
    """

    document_ref: str = Field(description="Backend storage reference.")
    candidate_id: Optional[str] = None
    raw_text: Optional[str] = Field(
        default=None, description="Extracted resume text (additive)."
    )


class ParseResumeResult(WireModel):
    """Backend: ``ParseResumeResult``."""

    skills: List[str] = Field(default_factory=list)
    experience_years: Optional[float] = None
    summary: Optional[str] = None
    meta: AiResultMeta


# =============================================================================
# v1/match-candidates
# =============================================================================


class MatchCandidatesInput(WireModel):
    """Backend: ``MatchCandidatesInput`` plus additive inline context."""

    requirement_id: str
    candidate_ids: List[str] = Field(default_factory=list)

    requirement: Optional[RequirementContext] = None
    candidates: List[CandidateContext] = Field(default_factory=list)


class CandidateMatchScore(WireModel):
    """Backend: ``CandidateMatchScore``. ``score`` is 0-100."""

    candidate_id: str
    score: float = Field(ge=0, le=100)
    rationale: Optional[str] = None


class MatchCandidatesResult(WireModel):
    """Backend: ``MatchCandidatesResult``."""

    matches: List[CandidateMatchScore] = Field(default_factory=list)
    meta: AiResultMeta


# =============================================================================
# v1/enrich-candidate
# =============================================================================


class EnrichCandidateInput(WireModel):
    """Backend: ``EnrichCandidateInput``."""

    profile_url: Optional[str] = None
    candidate_id: Optional[str] = None
    candidate: Optional[CandidateContext] = None


class EnrichCandidateResult(WireModel):
    """Backend: ``EnrichCandidateResult``."""

    skills: Optional[List[str]] = None
    headline: Optional[str] = None
    location: Optional[str] = None
    meta: AiResultMeta


# =============================================================================
# v1/boolean-search
# =============================================================================


class GenerateBooleanSearchInput(WireModel):
    """Backend: ``GenerateBooleanSearchInput`` plus additive inline context."""

    requirement_id: str
    requirement: Optional[RequirementContext] = None


class GenerateBooleanSearchResult(WireModel):
    """Backend: ``GenerateBooleanSearchResult``."""

    query: str
    meta: AiResultMeta


# =============================================================================
# v1/compliance-risk
# =============================================================================


class EvaluateComplianceRiskInput(WireModel):
    """Backend: ``EvaluateComplianceRiskInput`` plus additive inline context."""

    candidate_id: str
    requirement_id: str

    requirement: Optional[RequirementContext] = None
    candidate: Optional[CandidateContext] = None


class EvaluateComplianceRiskResult(WireModel):
    """
    Backend: ``EvaluateComplianceRiskResult``.

    Advisory only. The backend's deterministic compliance engine remains
    authoritative — this score never overrides it.
    """

    risk_score: float = Field(ge=0, le=100)
    factors: List[str] = Field(default_factory=list)
    meta: AiResultMeta


# =============================================================================
# v1/communication-draft
# =============================================================================


class GenerateCommunicationDraftInput(WireModel):
    """
    Backend: ``GenerateCommunicationDraftInput``.

    ``channel`` is constrained to the backend's union type ``'EMAIL' | 'SMS'``.
    """

    context: Dict[str, Any] = Field(default_factory=dict)
    channel: str = Field(description="EMAIL or SMS.")


class GenerateCommunicationDraftResult(WireModel):
    """
    Backend: ``GenerateCommunicationDraftResult``.

    A *draft*. Generation is deliberately separate from delivery: the backend
    owns sending, and a human must approve first outreach.
    """

    subject: Optional[str] = None
    body: str
    meta: AiResultMeta


# =============================================================================
# v1/analytics-insight
# =============================================================================


class GenerateAnalyticsInsightInput(WireModel):
    """Backend: ``GenerateAnalyticsInsightInput``."""

    payload: Dict[str, Any] = Field(default_factory=dict)


class GenerateAnalyticsInsightResult(WireModel):
    """Backend: ``GenerateAnalyticsInsightResult``."""

    insights: List[str] = Field(default_factory=list)
    meta: AiResultMeta


# =============================================================================
# Errors and health (AI-service-owned; no backend counterpart)
# =============================================================================


class ErrorResponse(WireModel):
    """
    Structured error body.

    Shaped to echo the backend's own error envelope
    ({ statusCode, code, message, traceId }) so failures read consistently
    across the stack. Stack traces are never included.
    """

    status_code: int
    code: str
    message: str
    trace_id: Optional[str] = None
    details: Optional[Dict[str, Any]] = None


class HealthResult(WireModel):
    """Liveness/readiness payload. Never contains secrets."""

    status: str
    service: str
    version: str
    llm_configured: bool
    auth_enabled: bool
    enabled_sourcing_providers: List[str] = Field(default_factory=list)
