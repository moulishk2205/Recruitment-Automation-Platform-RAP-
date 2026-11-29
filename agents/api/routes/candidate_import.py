"""
Candidate import endpoints — recruiter-driven ways to add people.

    POST /v1/import-urls     up to five public pages -> scored candidates
    POST /v1/resume-inbox    resume files -> the resume inbox folder

Both are bearer-authenticated like every other ``/v1`` route.

``import-urls`` answers synchronously: at most five pages, fetched and parsed
inside ``WEB_IMPORT_BUDGET_SECONDS`` (default 50s), well within the backend's
60s timeout for this call. Its ``rankedCandidates`` entries have exactly the
shape a sourcing job's ``AiJob.output.rankedCandidates`` has, so the backend
persists them through the same ingestion path.

``resume-inbox`` only stores files. The ``RESUME_INBOX`` provider reads them on
the next sourcing run. LinkedIn, Monster, Dice, Indeed, Glassdoor, ZipRecruiter
and CareerBuilder pages are never fetched; a resume from one of them reaches
RAP through this upload, as a file the recruiter downloaded themselves.
"""

from __future__ import annotations

import asyncio
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, Request
from pydantic import Field, field_validator

from api.contracts import AiResultMeta, RequirementContext, WireModel
from api.routes.extensions import _serialise_orchestration
from api.security import require_api_key
from core.errors import ContextRequiredError, PayloadTooLargeError
from core.mapping import requirement_context_to_schema
from core.meta import DETERMINISTIC, build_meta
from providers.web_page_source import MAX_URLS, validate_import_url
from services.resume_inbox_service import (
    MAX_UPLOAD_FILES,
    MAX_UPLOAD_REQUEST_BYTES,
    UPLOAD_SOURCES,
    parse_multipart_form,
    save_to_inbox,
)
from shared.logger import get_logger

logger = get_logger(__name__)

router = APIRouter(
    prefix="/v1", tags=["candidate-import"], dependencies=[Depends(require_api_key)]
)


# =============================================================================
# POST /v1/import-urls
# =============================================================================


class ImportUrlsInput(WireModel):
    """Pages a recruiter wants imported for one requirement."""

    requirement_id: str
    #: The same inline context the sourcing job takes. The AI service has no
    #: database, so it cannot resolve ``requirementId`` on its own.
    requirement: Optional[RequirementContext] = None
    urls: List[str] = Field(min_length=1, max_length=MAX_URLS)

    @field_validator("urls")
    @classmethod
    def _http_urls_only(cls, urls: List[str]) -> List[str]:
        cleaned = []
        for index, url in enumerate(urls):
            problem = validate_import_url(url)
            if problem:
                raise ValueError(f"urls[{index}]: {problem}")
            cleaned.append(url.strip())
        return cleaned


class SkippedUrlWire(WireModel):
    url: str
    #: BLOCKED_DOMAIN | ROBOTS_DISALLOWED | FETCH_FAILED | UNSUPPORTED_TYPE |
    #: NOT_A_CANDIDATE | PARSE_FAILED
    code: str
    reason: str


class ImportUrlsResult(WireModel):
    requirement_id: str
    #: Same entry shape as a sourcing job's rankedCandidates.
    ranked_candidates: List[Dict[str, Any]] = Field(default_factory=list)
    skipped: List[SkippedUrlWire] = Field(default_factory=list)
    meta: AiResultMeta


def get_url_import_service():
    """The import service; a function so tests can override it."""
    from services.url_import_service import UrlImportService

    return UrlImportService()


@router.post(
    "/import-urls",
    response_model=ImportUrlsResult,
    summary="Import candidates from up to five public pages a recruiter chose",
)
async def import_urls(
    body: ImportUrlsInput, service=Depends(get_url_import_service)
) -> ImportUrlsResult:
    """
    Read each page politely (robots.txt, honest User-Agent, low rate), parse it
    as a résumé, and score the people found against the requirement exactly as
    sourced candidates are scored. Every URL that yields no candidate is listed
    in ``skipped`` with a code and a reason the recruiter can act on.
    """
    if body.requirement is None:
        raise ContextRequiredError(
            "requirement",
            hint=(
                f"requirementId '{body.requirement_id}' cannot be resolved by the "
                "AI service, which has no database access. Send the requirement "
                "inline as the 'requirement' object, as for sourcing jobs."
            ),
        )

    requirement = requirement_context_to_schema(body.requirement)
    outcome = await service.run(
        requirement, body.urls, requirement_id=body.requirement_id
    )
    serialised = _serialise_orchestration(outcome.result)

    return ImportUrlsResult(
        requirement_id=body.requirement_id,
        ranked_candidates=serialised["rankedCandidates"],
        skipped=[
            SkippedUrlWire(url=s.url, code=s.code, reason=s.reason)
            for s in outcome.skipped
        ],
        # The configured model when Gemini read any page; otherwise every field
        # came from deterministic extraction and scoring.
        meta=build_meta("" if outcome.used_llm else DETERMINISTIC),
    )


# =============================================================================
# POST /v1/resume-inbox
# =============================================================================


class InboxFileWire(WireModel):
    file_name: str
    sha256: str


class RejectedFileWire(WireModel):
    file_name: str
    reason: str


class ResumeInboxUploadResult(WireModel):
    saved: List[InboxFileWire] = Field(default_factory=list)
    duplicates: List[InboxFileWire] = Field(default_factory=list)
    rejected: List[RejectedFileWire] = Field(default_factory=list)


_UPLOAD_OPENAPI = {
    "requestBody": {
        "required": True,
        "content": {
            "multipart/form-data": {
                "schema": {
                    "type": "object",
                    "required": ["source", "files"],
                    "properties": {
                        "source": {"type": "string", "enum": list(UPLOAD_SOURCES)},
                        "files": {
                            "type": "array",
                            "minItems": 1,
                            "maxItems": MAX_UPLOAD_FILES,
                            "items": {"type": "string", "format": "binary"},
                        },
                    },
                }
            }
        },
    }
}


@router.post(
    "/resume-inbox",
    response_model=ResumeInboxUploadResult,
    summary="Save resume files into the resume inbox for the next sourcing run",
    openapi_extra=_UPLOAD_OPENAPI,
)
async def upload_resumes(request: Request) -> ResumeInboxUploadResult:
    """
    ``multipart/form-data`` with ``source`` (email | monster | dice | other)
    and 1-20 ``files`` (.pdf .docx .txt .md .html, at most 10 MB each).
    """
    body = await _read_body(request, MAX_UPLOAD_REQUEST_BYTES)
    fields, files = parse_multipart_form(request.headers.get("content-type", ""), body)
    source = (fields.get("source") or [""])[0]

    # File IO and hashing the existing inbox: off the event loop.
    result = await asyncio.to_thread(save_to_inbox, files, source)

    return ResumeInboxUploadResult(
        saved=[InboxFileWire(**_snake(entry)) for entry in result.saved],
        duplicates=[InboxFileWire(**_snake(entry)) for entry in result.duplicates],
        rejected=[RejectedFileWire(**_snake(entry)) for entry in result.rejected],
    )


async def _read_body(request: Request, limit: int) -> bytes:
    """The request body, refused with 413 as soon as it passes ``limit`` bytes."""
    declared = (request.headers.get("content-length") or "").strip()
    if declared.isdigit() and int(declared) > limit:
        raise PayloadTooLargeError(_too_large_message(limit))
    chunks = bytearray()
    async for chunk in request.stream():
        chunks.extend(chunk)
        if len(chunks) > limit:
            raise PayloadTooLargeError(_too_large_message(limit))
    return bytes(chunks)


def _too_large_message(limit: int) -> str:
    return (
        f"The upload is larger than {limit // (1024 * 1024)} MB in total. "
        f"Send at most {MAX_UPLOAD_FILES} files of up to 10 MB each."
    )


def _snake(entry: Dict[str, str]) -> Dict[str, str]:
    return {("file_name" if key == "fileName" else key): value for key, value in entry.items()}
