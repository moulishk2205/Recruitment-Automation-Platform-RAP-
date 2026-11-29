"""
The eight AI endpoints the RAP backend calls.

Each handler is thin: validate, resolve context, delegate to a service, map the
result onto the backend's contract. The reasoning lives in ``agents/`` and
``core/``, never here.

Three principles govern every handler:

1. **Deterministic where it counts.** Matching, compliance scoring and boolean
   search are computed by rules, not generated. The LLM only ever explains a
   score that was already calculated; it cannot change one.
2. **No fabrication.** Missing context produces ``CONTEXT_REQUIRED`` (422); a
   missing credential produces ``LLM_NOT_CONFIGURED`` (503). Never an
   invented candidate, score or insight.
3. **Advisory only.** Nothing here decides anything. The backend owns the
   authoritative compliance gate and the recruiter makes the call.
"""

from __future__ import annotations

from typing import List, Optional

from fastapi import APIRouter, Depends

from api.contracts import (
    CandidateContext,
    CandidateMatchScore,
    EnrichCandidateInput,
    EnrichCandidateResult,
    EvaluateComplianceRiskInput,
    EvaluateComplianceRiskResult,
    GenerateAnalyticsInsightInput,
    GenerateAnalyticsInsightResult,
    GenerateBooleanSearchInput,
    GenerateBooleanSearchResult,
    GenerateCommunicationDraftInput,
    GenerateCommunicationDraftResult,
    MatchCandidatesInput,
    MatchCandidatesResult,
    ParseRequirementInput,
    ParseRequirementResult,
    ParseResumeInput,
    ParseResumeResult,
    RequirementContext,
)
from api.security import require_api_key
from core.boolean_search import build_boolean_query
from core.errors import ContextRequiredError, ValidationFailedError
from core.mapping import (
    candidate_context_to_schema,
    requirement_context_to_schema,
    requirement_to_parse_result,
    resume_to_parse_result,
)
from core.meta import DETERMINISTIC, build_meta
from services.analytics_service import AnalyticsInsightService
from services.communication_service import CommunicationDraftService
from services.compliance_risk_service import ComplianceRiskService
from services.enrichment_service import EnrichmentService
from services.matching_service import CandidateMatchingService
from services.requirement_service import RequirementParsingService
from services.resume_service import ResumeParsingService
from shared.logger import get_logger
from shared.schemas import RequirementSchema

logger = get_logger(__name__)

# Every AI route requires the shared bearer token.
router = APIRouter(prefix="/v1", tags=["ai"], dependencies=[Depends(require_api_key)])


# -----------------------------------------------------------------------------
# Context resolution
# -----------------------------------------------------------------------------


def _resolve_requirement(
    requirement: Optional[RequirementContext],
    requirement_id: str,
) -> RequirementSchema:
    """
    Turn inline requirement context into an internal schema, or fail loudly.

    The AI service holds no database, so an id alone is not resolvable. Saying
    so explicitly is the whole point: the alternative — returning a plausible
    result computed from nothing — is precisely the failure mode the charter
    forbids.
    """
    if requirement is None:
        raise ContextRequiredError(
            "requirement",
            hint=(
                f"requirementId '{requirement_id}' cannot be resolved by the AI "
                "service, which has no database access. Send the requirement "
                "inline as the optional 'requirement' object."
            ),
        )
    return requirement_context_to_schema(requirement)


def _resolve_candidates(
    candidates: List[CandidateContext],
    candidate_ids: List[str],
):
    """Map inline candidate context by id, failing when none was supplied."""
    if not candidates:
        raise ContextRequiredError(
            "candidates",
            hint=(
                f"{len(candidate_ids)} candidateId(s) were supplied but no "
                "candidate data. Send the candidates inline as the optional "
                "'candidates' array."
            ),
        )
    return candidates


# -----------------------------------------------------------------------------
# v1/parse-requirement
# -----------------------------------------------------------------------------


@router.post(
    "/parse-requirement",
    response_model=ParseRequirementResult,
    summary="Extract structured requirements from a job description",
)
async def parse_requirement(body: ParseRequirementInput) -> ParseRequirementResult:
    """Backend: ``AiServiceClient.parseRequirement``."""
    if not body.raw_text or not body.raw_text.strip():
        raise ValidationFailedError("rawText must not be empty.")

    logger.info(
        "parse-requirement",
        extra={
            "requirement_id": body.requirement_id,
            "raw_text_chars": len(body.raw_text),
        },
    )

    # Interactive: a recruiter is waiting on the form. One short attempt per
    # model keeps the reply inside the backend's 15s timeout; an overloaded
    # primary falls through to the next model instead of being retried.
    requirement = RequirementParsingService().parse(
        body.raw_text, timeout_seconds=10, max_retries=1
    )
    return requirement_to_parse_result(requirement)


# -----------------------------------------------------------------------------
# v1/parse-resume
# -----------------------------------------------------------------------------


@router.post(
    "/parse-resume",
    response_model=ParseResumeResult,
    summary="Extract structured candidate data from a resume",
)
async def parse_resume(body: ParseResumeInput) -> ParseResumeResult:
    """
    Backend: ``AiServiceClient.parseResume``.

    ``documentRef`` points into the backend's own object storage, which this
    service cannot read. The backend must extract the text and send it as
    ``rawText``.
    """
    if not body.raw_text or not body.raw_text.strip():
        raise ContextRequiredError(
            "rawText",
            hint=(
                f"documentRef '{body.document_ref}' is a backend storage "
                "reference the AI service cannot dereference. Extract the "
                "document text and send it as 'rawText'."
            ),
        )

    logger.info(
        "parse-resume",
        extra={
            "candidate_id": body.candidate_id,
            "document_ref": body.document_ref,
            "raw_text_chars": len(body.raw_text),
        },
    )

    resume = ResumeParsingService().parse(body.raw_text)
    return resume_to_parse_result(resume)


# -----------------------------------------------------------------------------
# v1/match-candidates
# -----------------------------------------------------------------------------


@router.post(
    "/match-candidates",
    response_model=MatchCandidatesResult,
    summary="Score candidates against a requirement (deterministic)",
)
async def match_candidates(body: MatchCandidatesInput) -> MatchCandidatesResult:
    """
    Backend: ``AiServiceClient.matchCandidates`` — called from
    ``SourcingService.requestMatch``.

    Scores are produced by ``MatchingCalculator``, a pure function of the
    requirement and the candidate. The LLM never sets a score; identical input
    always yields an identical number, which is what makes a ranking defensible
    to a candidate who asks why they were not shortlisted.
    """
    requirement = _resolve_requirement(body.requirement, body.requirement_id)
    candidates = _resolve_candidates(body.candidates, body.candidate_ids)

    logger.info(
        "match-candidates",
        extra={
            "requirement_id": body.requirement_id,
            "candidate_count": len(candidates),
        },
    )

    matches: List[CandidateMatchScore] = CandidateMatchingService().match_many(
        requirement=requirement,
        candidates=candidates,
        candidate_ids=body.candidate_ids,
    )

    return MatchCandidatesResult(matches=matches, meta=build_meta(DETERMINISTIC))


# -----------------------------------------------------------------------------
# v1/boolean-search
# -----------------------------------------------------------------------------


@router.post(
    "/boolean-search",
    response_model=GenerateBooleanSearchResult,
    summary="Generate a boolean sourcing query (deterministic)",
)
async def boolean_search(
    body: GenerateBooleanSearchInput,
) -> GenerateBooleanSearchResult:
    """
    Backend: ``AiServiceClient.generateBooleanSearch`` — called from
    ``SourcingService.generateBooleanSearch``.

    Deterministic string construction, so the same requirement always yields the
    same query and a recruiter can reproduce a search.
    """
    requirement = _resolve_requirement(body.requirement, body.requirement_id)

    query = build_boolean_query(requirement)

    logger.info(
        "boolean-search",
        extra={"requirement_id": body.requirement_id, "query_chars": len(query)},
    )

    if not query:
        raise ValidationFailedError(
            "The requirement contains no title, skills or work authorization to "
            "search on, so no meaningful query can be built."
        )

    return GenerateBooleanSearchResult(query=query, meta=build_meta(DETERMINISTIC))


# -----------------------------------------------------------------------------
# v1/compliance-risk
# -----------------------------------------------------------------------------


@router.post(
    "/compliance-risk",
    response_model=EvaluateComplianceRiskResult,
    summary="Advisory compliance risk (never authoritative)",
)
async def compliance_risk(
    body: EvaluateComplianceRiskInput,
) -> EvaluateComplianceRiskResult:
    """
    Backend: ``AiServiceClient.evaluateComplianceRisk``.

    **Advisory only.** The authoritative engine is ``evaluateCompliance()`` in
    ``RAP_Backend/services/compliance/src/domain/compliance-engine.ts``, which
    gates submission. The backend's own contract states it: "the deterministic
    engine remains authoritative". This endpoint surfaces risk factors for
    display; it must never be treated as a gate.
    """
    requirement = _resolve_requirement(body.requirement, body.requirement_id)

    if body.candidate is None:
        raise ContextRequiredError(
            "candidate",
            hint=(
                f"candidateId '{body.candidate_id}' cannot be resolved by the AI "
                "service. Send the candidate inline as the optional 'candidate' "
                "object."
            ),
        )

    logger.info(
        "compliance-risk",
        extra={
            "requirement_id": body.requirement_id,
            "candidate_id": body.candidate_id,
        },
    )

    return ComplianceRiskService().evaluate(
        requirement=requirement,
        candidate=candidate_context_to_schema(body.candidate),
    )


# -----------------------------------------------------------------------------
# v1/enrich-candidate
# -----------------------------------------------------------------------------


@router.post(
    "/enrich-candidate",
    response_model=EnrichCandidateResult,
    summary="Normalise and enrich a candidate profile",
)
async def enrich_candidate(body: EnrichCandidateInput) -> EnrichCandidateResult:
    """
    Backend: ``AiServiceClient.enrichCandidate``.

    Enrichment here means normalising and deriving from data the caller already
    holds — canonicalising skills, composing a headline. It does **not** mean
    fetching the profile behind ``profileUrl``: retrieving a third-party profile
    page requires authorised API access, and scraping one is both a platform
    terms violation and outside this service's remit.
    """
    if body.candidate is None:
        raise ContextRequiredError(
            "candidate",
            hint=(
                "The AI service does not fetch external profile URLs — that "
                "requires an authorised provider integration. Send the "
                "candidate data inline as the optional 'candidate' object."
            ),
        )

    logger.info("enrich-candidate", extra={"candidate_id": body.candidate_id})

    return EnrichmentService().enrich(
        candidate_context_to_schema(body.candidate),
        profile_url=body.profile_url,
    )


# -----------------------------------------------------------------------------
# v1/communication-draft
# -----------------------------------------------------------------------------


@router.post(
    "/communication-draft",
    response_model=GenerateCommunicationDraftResult,
    summary="Draft candidate outreach (never sends)",
)
async def communication_draft(
    body: GenerateCommunicationDraftInput,
) -> GenerateCommunicationDraftResult:
    """
    Backend: ``AiServiceClient.generateCommunicationDraft``.

    Returns a **draft**. Delivery belongs to the backend's notifications
    package, and a human must approve first outreach before anything reaches a
    candidate. This endpoint has no send capability of any kind.
    """
    logger.info(
        "communication-draft",
        extra={"channel": body.channel, "context_keys": len(body.context)},
    )

    return CommunicationDraftService().draft(
        channel=body.channel,
        context=body.context,
    )


# -----------------------------------------------------------------------------
# v1/analytics-insight
# -----------------------------------------------------------------------------


@router.post(
    "/analytics-insight",
    response_model=GenerateAnalyticsInsightResult,
    summary="Narrative insights over recruitment funnel data",
)
async def analytics_insight(
    body: GenerateAnalyticsInsightInput,
) -> GenerateAnalyticsInsightResult:
    """
    Backend: ``AiServiceClient.generateAnalyticsInsight``.

    Insights are derived strictly from the supplied payload. When the payload is
    empty or too thin to support a conclusion, the service says so rather than
    producing a confident-sounding statistic that nothing supports.
    """
    logger.info(
        "analytics-insight", extra={"payload_keys": len(body.payload)}
    )

    return AnalyticsInsightService().analyse(body.payload)
