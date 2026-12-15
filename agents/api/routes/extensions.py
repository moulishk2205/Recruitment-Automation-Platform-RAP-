"""
Extension endpoints — capabilities the backend's original contract did not cover.

**The eight original endpoints are untouched.** These are additive routes for
work the backend has no synchronous contract for:

    POST /v1/sourcing-jobs        start async sourcing        -> 202 + jobId
    GET  /v1/sourcing-jobs/{id}   poll job status
    POST /v1/copilot/query        grounded recruiter Q&A
    POST /v1/interview/analyze    interview feedback analysis

Why sourcing is asynchronous
----------------------------
A multi-provider search takes far longer than the backend's 15s HTTP timeout
(``AI_SERVICE_TIMEOUT_MS``). Forcing it into a synchronous call would guarantee
timeouts. So sourcing follows the job pattern the backend already models with
its ``AiJob`` entity: accept, return ``202`` immediately, work in the
background, then deliver the result to a callback URL — and remain pollable in
case that delivery fails.

Contract changes required on the backend to consume these are documented in
``docs/BACKEND_HANDOFF.md``.
"""

from __future__ import annotations

import asyncio
import os
import uuid
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, Response
from pydantic import ConfigDict, Field
from pydantic.alias_generators import to_camel

from api.contracts import CandidateContext, RequirementContext, WireModel
from api.security import require_api_key
from core.errors import AiServiceError, ContextRequiredError
from core.ingestion import linkedin_url_or_none
from core.jobs import AGENT_SOURCING, AiJob, JobRunner, JobStore
from core.mapping import requirement_context_to_schema
from core.meta import DETERMINISTIC, build_meta
from api.contracts import AiResultMeta
from agents.scheduling_agent.agent import ScheduleMeetingInput, ScheduledMeeting
from shared.context import get_correlation_id
from shared.logger import get_logger

logger = get_logger(__name__)

router = APIRouter(
    prefix="/v1", tags=["extensions"], dependencies=[Depends(require_api_key)]
)

# Process-wide job registry. Deliberately in-memory: the backend's AiJob is the
# durable record (§4). See core/jobs.py.
_job_store = JobStore()


def _build_runner() -> JobRunner:
    """
    Build the runner with a live callback client.

    The client authenticates with the same shared secret the backend uses
    inbound, so one value secures both directions of the integration.
    """
    from core.callback_client import BackendCallbackClient
    from shared.config import Settings

    return JobRunner(
        store=_job_store,
        callback_client=BackendCallbackClient(api_key=Settings.AI_SERVICE_API_KEY),
    )


_job_runner = _build_runner()


def get_job_store() -> JobStore:
    return _job_store


def get_job_runner() -> JobRunner:
    return _job_runner


# =============================================================================
# Sourcing jobs
# =============================================================================


class StartSourcingInput(WireModel):
    """Request to begin an asynchronous sourcing run."""

    requirement_id: str
    requirement: Optional[RequirementContext] = None
    #: Internal candidates the backend already holds, searched before external
    #: portals (the backend's own "internal DB first" rule).
    internal_candidates: List[CandidateContext] = Field(default_factory=list)
    #: Where to POST the result. Omit to poll instead.
    callback_url: Optional[str] = None
    max_results_per_provider: int = Field(default=25, ge=1, le=200)
    #: Limit this run to some of the enabled providers, e.g. ["internal"] to
    #: rank only the recruiter's own talent pool. Names outside
    #: SOURCING_ENABLED_PROVIDERS are ignored, so a caller cannot switch on a
    #: source the operator turned off.
    providers: Optional[List[str]] = None

    #: The backend's own AiJob id. When present the callback is addressed to it,
    #: so the result lands on the row the backend is already tracking rather
    #: than on a second identifier the backend has never seen.
    backend_job_id: Optional[str] = None
    #: Correlation id when the caller cannot set the x-request-id header.
    correlation_id: Optional[str] = None


class SourcingJobAccepted(WireModel):
    job_id: str
    status: str
    requirement_id: str
    poll_url: str
    meta: AiResultMeta


class SourcingJobStatus(WireModel):
    job_id: str
    status: str
    requirement_id: Optional[str] = None
    output: Optional[Dict[str, Any]] = None
    error: Optional[str] = None
    started_at: Optional[str] = None
    finished_at: Optional[str] = None
    latency_ms: Optional[int] = None
    meta: AiResultMeta


@router.post(
    "/sourcing-jobs",
    response_model=SourcingJobAccepted,
    status_code=202,
    summary="Start an asynchronous multi-provider sourcing run",
)
async def start_sourcing_job(
    body: StartSourcingInput, response: Response
) -> SourcingJobAccepted:
    """Accept a sourcing run and execute it in the background."""
    if body.requirement is None:
        raise ContextRequiredError(
            "requirement",
            hint=(
                f"requirementId '{body.requirement_id}' cannot be resolved by the "
                "AI service, which has no database access. Send the requirement "
                "inline as the optional 'requirement' object."
            ),
        )

    requirement = requirement_context_to_schema(body.requirement)

    # Adopt the backend's job id when it supplied one. Minting our own would
    # mean the callback addressed a job the backend has no record of, and the
    # recruiter's UI would poll a row that never completes.
    job_id = body.backend_job_id or str(uuid.uuid4())

    internal_pool = _to_sourced_candidates(body.internal_candidates)

    async def run() -> Dict[str, Any]:
        from agents.sourcing_agent.agent import SourcingAgent
        from orchestrator.recruitment_orchestrator import RecruitmentOrchestrator
        from providers.router import build_router

        enabled = None
        if body.providers:
            from shared.config import Settings

            allowed = {p.lower() for p in Settings.SOURCING_ENABLED_PROVIDERS}
            enabled = [p for p in body.providers if p.lower() in allowed]
        router_ = build_router(enabled=enabled, internal_pool=internal_pool)
        orchestrator = RecruitmentOrchestrator(
            sourcing_agent=SourcingAgent(router=router_)
        )
        result = await orchestrator.run(
            requirement,
            requirement_id=body.requirement_id,
            max_results_per_provider=body.max_results_per_provider,
        )
        return _serialise_orchestration(result)

    job = AiJob(
        id=job_id,
        agent=AGENT_SOURCING,
        entity_type="Requirement",
        entity_id=body.requirement_id,
        correlation_id=get_correlation_id() or body.correlation_id,
        # An empty string means the backend could not build a callback URL
        # (BACKEND_PUBLIC_URL unset); treat that as "poll me" rather than
        # attempting a request to nowhere.
        callback_url=(body.callback_url or "").strip() or None,
    )

    await get_job_runner().submit(job, run)
    # Serverless hosts (Vercel) freeze the process once the response is sent,
    # which would kill a background run. There, finish the run (and its
    # callback) before replying.
    if os.getenv("AI_JOBS_INLINE", "").lower() == "true":
        try:
            await get_job_runner().wait(job_id, timeout=float(os.getenv("AI_JOBS_INLINE_TIMEOUT", "50")))
        except asyncio.TimeoutError:
            logger.warning("inline sourcing run exceeded its time budget | job_id=%s", job_id)

    logger.info(
        "sourcing job accepted",
        extra={
            "job_id": job_id,
            "requirement_id": body.requirement_id,
            "has_callback": bool(body.callback_url),
            "internal_pool": len(internal_pool),
        },
    )

    response.headers["Location"] = f"/v1/sourcing-jobs/{job_id}"

    return SourcingJobAccepted(
        job_id=job_id,
        status=job.status,
        requirement_id=body.requirement_id,
        poll_url=f"/v1/sourcing-jobs/{job_id}",
        meta=build_meta(DETERMINISTIC),
    )


@router.get(
    "/sourcing-jobs/{job_id}",
    response_model=SourcingJobStatus,
    summary="Poll a sourcing job",
)
async def get_sourcing_job(job_id: str) -> SourcingJobStatus:
    job = await get_job_store().get(job_id)

    if job is None:
        raise JobNotFoundError(job_id)

    return SourcingJobStatus(
        job_id=job.id,
        status=job.status,
        requirement_id=job.entity_id,
        output=job.output,
        error=job.error,
        started_at=job.started_at,
        finished_at=job.finished_at,
        latency_ms=job.latency_ms,
        meta=build_meta(DETERMINISTIC),
    )


class JobNotFoundError(AiServiceError):
    status_code = 404
    code = "JOB_NOT_FOUND"

    def __init__(self, job_id: str) -> None:
        super().__init__(
            f"No sourcing job with id '{job_id}'.", details={"jobId": job_id}
        )


# =============================================================================
# Copilot
# =============================================================================


class CopilotQueryInput(WireModel):
    """A recruiter question plus the RAP data it may be answered from."""

    question: str
    context: "CopilotContextWire"


class CopilotCandidateWire(WireModel):
    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=True, extra="ignore"
    )

    candidate_id: str
    full_name: Optional[str] = None
    rank: Optional[int] = None
    match_score: Optional[float] = None
    compliance_score: Optional[float] = None
    compliance_passed: Optional[bool] = None
    matched_skills: List[str] = Field(default_factory=list)
    missing_skills: List[str] = Field(default_factory=list)
    total_experience: Optional[float] = None
    current_company: Optional[str] = None
    location: Optional[str] = None
    pipeline_stage: Optional[str] = None
    last_contacted_at: Optional[str] = None
    responded: Optional[bool] = None
    rejection_reason: Optional[str] = None


class CopilotContextWire(WireModel):
    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=True, extra="ignore"
    )

    requirement_id: Optional[str] = None
    requirement_title: Optional[str] = None
    required_skills: List[str] = Field(default_factory=list)
    openings: Optional[int] = None
    candidates: List[CopilotCandidateWire] = Field(default_factory=list)


CopilotQueryInput.model_rebuild()


class CopilotQueryResult(WireModel):
    answer: str
    intent: str
    referenced_candidate_ids: List[str] = Field(default_factory=list)
    grounded: bool = True
    meta: AiResultMeta


@router.post(
    "/copilot/query",
    response_model=CopilotQueryResult,
    summary="Grounded recruiter Q&A over supplied RAP data",
)
async def copilot_query(body: CopilotQueryInput) -> CopilotQueryResult:
    """
    Answer a recruiter's question.

    Grounded strictly in the supplied context — the Copilot has no database and
    cannot reference a candidate the caller did not send.
    """
    from agents.copilot_agent.agent import (
        CopilotAgent,
        CopilotCandidate,
        CopilotContext,
    )

    context = CopilotContext(
        requirement_id=body.context.requirement_id,
        requirement_title=body.context.requirement_title,
        required_skills=body.context.required_skills,
        openings=body.context.openings,
        candidates=[
            CopilotCandidate(**c.model_dump()) for c in body.context.candidates
        ],
    )

    agent = CopilotAgent()
    result = agent.answer(body.question, context)

    return CopilotQueryResult(
        answer=result.answer,
        intent=result.intent,
        referenced_candidate_ids=result.referenced_candidate_ids,
        grounded=result.grounded,
        meta=build_meta(result.model),
    )


# =============================================================================
# Interview intelligence
# =============================================================================


class InterviewFeedbackWire(WireModel):
    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=True, extra="ignore"
    )

    interviewer: Optional[str] = None
    round_name: Optional[str] = None
    rating: Optional[float] = None
    technical_rating: Optional[float] = None
    communication_rating: Optional[float] = None
    comments: Optional[str] = None
    recommendation: Optional[str] = None


class InterviewAnalyzeInput(WireModel):
    candidate_id: Optional[str] = None
    requirement_id: Optional[str] = None
    feedback: List[InterviewFeedbackWire] = Field(default_factory=list)


class InterviewAnalyzeResult(WireModel):
    summary: str
    strengths: List[str] = Field(default_factory=list)
    concerns: List[str] = Field(default_factory=list)
    technical_summary: Optional[str] = None
    behavioural_summary: Optional[str] = None
    follow_up_questions: List[str] = Field(default_factory=list)
    recommendation: str
    confidence: float
    average_rating: Optional[float] = None
    panel_size: int
    flagged_for_review: List[str] = Field(default_factory=list)
    meta: AiResultMeta


@router.post(
    "/interview/analyze",
    response_model=InterviewAnalyzeResult,
    summary="Summarise interview feedback (advisory)",
)
async def interview_analyze(body: InterviewAnalyzeInput) -> InterviewAnalyzeResult:
    """
    Analyse a panel's interview feedback.

    Advisory only — the recommendation is derived from the panel's own ratings,
    and the hiring decision stays with the hiring manager.
    """
    from agents.interview_agent.agent import (
        InterviewAgent,
        InterviewAnalysisInput,
        InterviewFeedback,
    )

    payload = InterviewAnalysisInput(
        candidate_id=body.candidate_id,
        requirement_id=body.requirement_id,
        feedback=[InterviewFeedback(**f.model_dump()) for f in body.feedback],
    )

    analysis = InterviewAgent().analyse(payload)

    return InterviewAnalyzeResult(
        summary=analysis.summary,
        strengths=analysis.strengths,
        concerns=analysis.concerns,
        technical_summary=analysis.technical_summary,
        behavioural_summary=analysis.behavioural_summary,
        follow_up_questions=analysis.follow_up_questions,
        recommendation=analysis.recommendation,
        confidence=analysis.confidence,
        average_rating=analysis.average_rating,
        panel_size=analysis.panel_size,
        flagged_for_review=analysis.flagged_for_review,
        meta=build_meta(analysis.model),
    )


# =============================================================================
# Interview scheduling
# =============================================================================


class ScheduleInterviewResult(ScheduledMeeting):
    """A proposed interview slot + drafted invite, with result provenance."""

    meta: AiResultMeta


@router.post(
    "/schedule-interview",
    response_model=ScheduleInterviewResult,
    summary="Propose an interview slot and draft the invite (advisory)",
)
async def schedule_interview(body: ScheduleMeetingInput) -> ScheduleInterviewResult:
    """
    Propose a concrete interview slot with the recruiter and draft the invite.

    The final hop after sourcing/ranking. Deterministic and advisory: it returns
    a PROPOSED slot + ready-to-send invite; the backend creates the calendar
    event (via its CALENDAR_PROVIDER) and records the Interview.
    """
    from agents.scheduling_agent.agent import SchedulingAgent

    result = SchedulingAgent().schedule(body)
    return ScheduleInterviewResult(**result.model_dump(), meta=build_meta(result.model))



# =============================================================================
# Helpers
# =============================================================================


_SOURCE_LABELS = {
    "HACKER_NEWS": "Hacker News",
    "GITHUB": "GitHub",
    "EMAIL_INBOX": "the email inbox",
    "WEB": "a public web page",
    "MONSTER": "Monster",
    "DICE": "Dice",
}


def _source_label(source: Optional[str]) -> str:
    return _SOURCE_LABELS.get((source or "").upper(), (source or "RAP").replace("_", " ").title())


def _to_sourced_candidates(contexts: List[CandidateContext]):
    """Convert backend-supplied candidates into the internal-provider pool."""
    from providers.base import SourcedCandidate

    pool = []
    for index, ctx in enumerate(contexts):
        pool.append(
            SourcedCandidate(
                source="INTERNAL",
                source_candidate_id=ctx.id or f"internal-{index}",
                profile_url=ctx.source_url,
                source_metadata={
                    "method": "INTERNAL_DB",
                    "evidence": (
                        f"Found in your talent pool (originally from {_source_label(ctx.original_source)})"
                        if ctx.original_source
                        else "Found in your talent pool"
                    ),
                },
                full_name=ctx.full_name,
                email=ctx.email,
                phone=ctx.phone,
                location=ctx.location,
                headline=ctx.headline,
                current_company=ctx.current_company,
                current_designation=ctx.current_designation,
                total_experience=ctx.total_experience_years,
                skills=list(ctx.skills or []),
                education=list(ctx.education or []),
                certifications=list(ctx.certifications or []),
                notice_period=ctx.notice_period,
                resume_text=ctx.resume_text,
            )
        )
    return pool


def _serialise_orchestration(result) -> Dict[str, Any]:
    """
    Shape the orchestration result for the backend's ``AiJob.output``.

    Includes coverage explicitly so the backend and UI can report which sources
    actually ran, rather than implying complete coverage of a partial search.
    """
    ranked: List[Dict[str, Any]] = []

    if result.ranking is not None:
        for entry in result.ranking.ranked_candidates:
            provenance = [
                _serialise_provenance(p) for p in (entry.resume.provenance or [])
            ]
            # The primary source is the first contributing one.
            primary = provenance[0] if provenance else {}
            ranked.append(
                {
                    "rank": entry.rank,
                    # Real name or null — never invented. ``handle`` is the
                    # display fallback when no name is known.
                    "fullName": entry.resume.full_name,
                    "email": entry.resume.email,
                    # Contact + provenance fields so the backend can persist these
                    "phone": entry.resume.phone,
                    "source": primary.get("source"),
                    "sourceCandidateId": primary.get("sourceCandidateId"),
                    "sourceUrl": primary.get("sourceUrl"),
                    "sourcedAt": primary.get("retrievedAt"),
                    "handle": entry.resume.handle,
                    "github": entry.resume.github,
                    # LinkedIn URLs only; any other URL here would mislabel
                    # where the candidate was found.
                    "linkedin": linkedin_url_or_none(entry.resume.linkedin),
                    "provenance": provenance,
                    "currentCompany": entry.resume.current_company,
                    "currentDesignation": entry.resume.current_designation,
                    "workAuthorization": entry.resume.work_authorization,
                    "location": entry.resume.location,
                    "totalExperience": entry.resume.total_experience,
                    "skills": entry.resume.skills,
                    "finalScore": entry.score.final_score,
                    "matchScore": entry.score.matching_score,
                    # The location component of matchScore and its one-line
                    # reason, both from the deterministic calculator.
                    "locationScore": entry.matching.location_score,
                    "locationNote": entry.matching.location_note,
                    "complianceScore": entry.score.compliance_score,
                    "recommendation": entry.matching.recommendation,
                    "matchedSkills": entry.matching.matched_skills,
                    "missingSkills": entry.matching.missing_skills,
                    "compliancePassed": entry.compliance.passed,
                }
            )

    sourcing = result.sourcing
    ingestion_report = (
        sourcing.ingestion.report.model_dump(by_alias=True) if sourcing else {}
    )

    return {
        "requirementId": result.requirement_id,
        "candidateCount": len(result.candidates),
        "rankedCandidates": ranked,
        "coverage": {
            "note": sourcing.coverage_note() if sourcing else None,
            "providersSucceeded": sourcing.providers_succeeded if sourcing else [],
            "providersFailed": sourcing.providers_failed if sourcing else [],
            "isPartial": sourcing.is_partial if sourcing else False,
        },
        "ingestion": ingestion_report,
        "stagesCompleted": result.stages_completed,
        "errors": [e.model_dump(by_alias=True) for e in result.errors],
        "durationSeconds": round(result.duration_seconds, 2),
    }


def _serialise_provenance(entry: Dict[str, Any]) -> Dict[str, Any]:
    """One provenance entry in the wire contract's camelCase shape."""
    return {
        "source": entry.get("source"),
        "sourceCandidateId": entry.get("source_candidate_id"),
        "sourceUrl": entry.get("profile_url"),
        "retrievedAt": entry.get("retrieved_at"),
        "method": entry.get("method"),
        "evidence": entry.get("evidence"),
    }
