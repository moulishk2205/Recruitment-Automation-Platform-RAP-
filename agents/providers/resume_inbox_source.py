"""
Resume inbox candidate source — resumes the recruiting team already holds.

Recruiters receive resumes in ways this service can use without touching anyone
else's website: as email attachments, as files a recruiter downloads by hand
from a job board seat the team pays for (Monster, Dice), and as files sent
directly. All of them end up as files. This provider reads a local folder of
them::

    data/resume_inbox/              (or RESUME_INBOX_DIR)
        email/      -> EMAIL_INBOX   EMAIL_ATTACHMENT   (scripts/fetch_inbox_resumes.py)
        monster/    -> MONSTER       MANUAL_UPLOAD      (downloaded by a recruiter)
        dice/       -> DICE          MANUAL_UPLOAD      (downloaded by a recruiter)
        anything else, or the root -> DIRECT  MANUAL_UPLOAD

Nothing here contacts Monster, Dice or a mail server. The subfolder records how
a file arrived; it is the recruiter's statement, not something inferred.

Parsing
-------
Files (.pdf, .docx, .txt, .md, .html) are converted to text with MarkItDown and
parsed by the existing Gemini resume path (``services/resume_service.py``) —
same prompt, same "missing stays missing" rule. Parsed results are cached by the
sha256 of the file bytes at ``data/cache/resume_inbox/<sha>.json``, so a
sourcing run only spends an LLM call on files it has not seen.

Without Gemini (no key, or the call fails) a deterministic fallback extracts
only what a pattern can find with certainty: email, phone, LinkedIn and GitHub
profile URLs. It never guesses a name — ``full_name`` stays None — and the
record carries ``parse_quality="fallback"`` so nobody mistakes it for a full
parse. Fallback results are not cached; the next run with Gemini parses
properly.

The candidate files and the cache hold personal data. Both live under
git-ignored paths and are never committed.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, Iterator, List, NamedTuple, Optional, Set, Tuple

from core.errors import ValidationFailedError
from core.search_strategy import SearchStrategy
from providers.base import CandidateSource, SourcedCandidate
from shared.logger import get_logger
from shared.schemas import PIPELINE_ONLY_RESUME_FIELDS, ResumeSchema
from shared.skill_normalizer import SkillNormalizer

logger = get_logger(__name__)

_REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_INBOX_DIR = _REPO_ROOT / "data" / "resume_inbox"
DEFAULT_CACHE_DIR = _REPO_ROOT / "data" / "cache" / "resume_inbox"

SUPPORTED_EXTENSIONS = (".pdf", ".docx", ".txt", ".md", ".html")

#: Larger than any real resume; refusing it keeps one stray archive from
#: stalling the run.
MAX_FILE_BYTES = 10 * 1024 * 1024

#: Bump when the cached shape or the parse path changes, to force a re-parse.
CACHE_VERSION = 1

#: First folder under the inbox -> (source identifier, acquisition method).
SUBFOLDER_SOURCES: Dict[str, Tuple[str, str]] = {
    "email": ("EMAIL_INBOX", "EMAIL_ATTACHMENT"),
    "monster": ("MONSTER", "MANUAL_UPLOAD"),
    "dice": ("DICE", "MANUAL_UPLOAD"),
}
DEFAULT_SOURCE: Tuple[str, str] = ("DIRECT", "MANUAL_UPLOAD")

PARSE_LLM = "llm"
PARSE_FALLBACK = "fallback"

#: Resume text -> ResumeSchema. Raises when it cannot parse.
ResumeParserFn = Callable[[str], ResumeSchema]
#: File path -> extracted text.
TextConverterFn = Callable[[Path], str]


def resolve_inbox_dir(inbox_dir: Optional[os.PathLike] = None) -> Path:
    """The inbox folder: ``inbox_dir``, else ``RESUME_INBOX_DIR``, else ``<repo>/data/resume_inbox``."""
    configured_dir = inbox_dir or (os.getenv("RESUME_INBOX_DIR") or "").strip()
    return Path(configured_dir).expanduser() if configured_dir else DEFAULT_INBOX_DIR


def default_resume_parser(
    timeout_seconds: Optional[int] = None, max_retries: Optional[int] = None
) -> ResumeParserFn:
    """
    The existing Gemini resume path (``services/resume_service.py``).

    Raises ``LlmNotConfiguredError`` without a key, which sends the text to the
    deterministic fallback.
    """
    from services.resume_service import ResumeParsingService

    service = ResumeParsingService()

    def parse(text: str) -> ResumeSchema:
        return service.parse(text, timeout_seconds=timeout_seconds, max_retries=max_retries)

    return parse


class ParsedResume(NamedTuple):
    resume: ResumeSchema
    #: PARSE_LLM (a fresh or cached LLM parse) or PARSE_FALLBACK.
    quality: str
    #: Why the fallback was used (an error type), when it was.
    fallback_reason: Optional[str] = None
    cache_hit: bool = False


class ResumeTextParser:
    """
    Resume text -> ``ResumeSchema``: cache, then the Gemini resume path, then
    the deterministic fallback.

    Parsed results are cached by sha256 at ``<cache_dir>/<sha>.json``; fallback
    results never are, so the next run with Gemini parses properly. Use one
    instance per run: after the first LLM failure the remaining texts go
    straight to the fallback rather than each paying for retries.
    """

    def __init__(
        self,
        parser: ResumeParserFn,
        cache_dir: os.PathLike,
        label: str = "resume inbox",
    ) -> None:
        self._parser = parser
        self.cache_dir = Path(cache_dir)
        self._label = label
        #: Set once the LLM fails; later texts skip straight to the fallback.
        self.llm_error: Optional[str] = None
        self.counts: Dict[str, int] = {"cache_hits": 0, "llm": 0, "fallback": 0}

    def parse(self, text: str, sha: str) -> ParsedResume:
        """Parse ``text``, whose cache key is ``sha``. Never raises for an LLM problem."""
        resume = self._read_cache(sha)
        if resume is not None:
            self.counts["cache_hits"] += 1
            return ParsedResume(resume, PARSE_LLM, cache_hit=True)

        fallback_reason = self.llm_error
        if self.llm_error is None:
            try:
                resume = _strip_pipeline_fields(self._parser(text))
                self._write_cache(sha, resume)
                self.counts["llm"] += 1
                return ParsedResume(resume, PARSE_LLM)
            except ValidationFailedError as exc:
                # This text only (too short to be a resume); the LLM is fine.
                fallback_reason = type(exc).__name__
            except Exception as exc:  # noqa: BLE001
                # Unavailable or failing: stop paying for retries on every
                # remaining text this run.
                fallback_reason = self.llm_error = type(exc).__name__
                logger.info(
                    f"{self._label}: LLM parse unavailable, using fallback extraction",
                    extra={"error_type": self.llm_error},
                )

        self.counts["fallback"] += 1
        return ParsedResume(fallback_parse(text), PARSE_FALLBACK, fallback_reason)

    def _cache_path(self, sha: str) -> Path:
        return self.cache_dir / f"{sha}.json"

    def _read_cache(self, sha: str) -> Optional[ResumeSchema]:
        path = self._cache_path(sha)
        if not path.is_file():
            return None
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
            if payload.get("cache_version") != CACHE_VERSION:
                return None
            return _strip_pipeline_fields(ResumeSchema(**payload["parsed"]))
        except Exception as exc:  # noqa: BLE001
            # A corrupt entry is re-parsed, not trusted.
            logger.info(
                f"{self._label} cache entry ignored",
                extra={"error_type": type(exc).__name__},
            )
            return None

    def _write_cache(self, sha: str, resume: ResumeSchema) -> None:
        payload = {
            "cache_version": CACHE_VERSION,
            "sha256": sha,
            "parse_quality": PARSE_LLM,
            "parsed_at": _iso_utc(datetime.now(timezone.utc).timestamp()),
            "parsed": resume.model_dump(exclude=set(PIPELINE_ONLY_RESUME_FIELDS)),
        }
        path = self._cache_path(sha)
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            temporary = path.with_suffix(".json.tmp")
            temporary.write_text(json.dumps(payload, indent=2), encoding="utf-8")
            os.replace(temporary, path)
        except OSError as exc:
            # Losing the cache costs a re-parse next run, nothing more.
            logger.warning(
                f"{self._label} cache write failed",
                extra={"error_type": type(exc).__name__},
            )


class ResumeInboxSource(CandidateSource):
    """Candidates from resume files in a local inbox folder."""

    NAME = "RESUME_INBOX"
    REQUIRES_CREDENTIALS = False

    def __init__(
        self,
        inbox_dir: Optional[os.PathLike] = None,
        cache_dir: Optional[os.PathLike] = None,
        parser: Optional[ResumeParserFn] = None,
        converter: Optional[TextConverterFn] = None,
    ) -> None:
        """
        Parameters
        ----------
        inbox_dir:
            Folder to read. Defaults to ``RESUME_INBOX_DIR``, then
            ``<repo>/data/resume_inbox``.
        cache_dir:
            Where parsed results are cached. Defaults to
            ``<repo>/data/cache/resume_inbox``.
        parser / converter:
            Injected in tests. Default to the Gemini resume path and MarkItDown.
        """
        self.inbox_dir = resolve_inbox_dir(inbox_dir)
        self.cache_dir = Path(cache_dir) if cache_dir else DEFAULT_CACHE_DIR
        self._parser = parser
        self._converter = converter
        self._markitdown = None
        #: (path relative to the inbox, reason) for each file the last read skipped.
        self.last_skipped: List[Tuple[str, str]] = []

    @property
    def configured(self) -> bool:
        # A local folder needs no credential, and an empty inbox is a legitimate
        # state — unlike a missing API key.
        return True

    # ------------------------------------------------------------------

    async def search(self, strategy: SearchStrategy) -> List[SourcedCandidate]:
        """
        Read the inbox and return its candidates, best skill overlap first.

        Ordering here is retrieval only — the deterministic matcher and ranker
        still score every candidate. The cap is ``max_results_per_provider``.
        """
        if not strategy.is_searchable():
            return []

        # File IO, and a blocking Gemini call per uncached file: off the loop.
        candidates = await asyncio.to_thread(self.load_candidates)

        order = sorted(
            range(len(candidates)),
            key=lambda i: (_skill_overlap(candidates[i], strategy), -i),
            reverse=True,
        )
        return [candidates[i] for i in order][: strategy.max_results_per_provider]

    def load_candidates(self) -> List[SourcedCandidate]:
        """Read, convert and parse every supported file in the inbox."""
        skipped: List[Tuple[str, str]] = []
        candidates: List[SourcedCandidate] = []
        seen: Set[Tuple[str, str]] = set()
        # One per run: after the first LLM failure later files skip to fallback.
        # The lambda keeps the Gemini path unbuilt when every file is cached.
        text_parser = ResumeTextParser(
            parser=lambda text: self.parser(text), cache_dir=self.cache_dir
        )

        if not self.inbox_dir.is_dir():
            logger.info(
                "resume inbox folder not found; nothing to read",
                extra={"inbox_dir": str(self.inbox_dir)},
            )
            self.last_skipped = skipped
            return candidates

        for path in self._iter_files():
            relative = path.relative_to(self.inbox_dir)
            source, method = _source_for(relative)

            reason = _skip_reason(path)
            if reason:
                skipped.append((relative.as_posix(), reason))
                continue

            try:
                data = path.read_bytes()
            except OSError as exc:
                skipped.append((relative.as_posix(), f"unreadable ({type(exc).__name__})"))
                continue

            sha = hashlib.sha256(data).hexdigest()
            if (source, sha) in seen:
                skipped.append((relative.as_posix(), "duplicate of another file with the same content"))
                continue
            seen.add((source, sha))

            try:
                text = (self.converter(path) or "").strip()
            except Exception as exc:  # noqa: BLE001
                skipped.append(
                    (relative.as_posix(), f"text extraction failed ({type(exc).__name__})")
                )
                continue
            if not text:
                skipped.append(
                    (relative.as_posix(), "no extractable text (a scanned PDF needs OCR first)")
                )
                continue

            parsed = text_parser.parse(text, sha)

            candidates.append(
                self._to_candidate(
                    resume=parsed.resume,
                    quality=parsed.quality,
                    fallback_reason=parsed.fallback_reason,
                    sha=sha,
                    text=text,
                    path=path,
                    relative=relative,
                    source=source,
                    method=method,
                )
            )

        for relative_path, reason in skipped:
            # Extension and reason only: file names often carry a person's name.
            logger.info(
                "resume inbox file skipped",
                extra={"extension": Path(relative_path).suffix.lower(), "reason": reason},
            )

        logger.info(
            "resume inbox read",
            extra={"candidates": len(candidates), "skipped": len(skipped), **text_parser.counts},
        )
        self.last_skipped = skipped
        return candidates

    # ------------------------------------------------------------------

    @property
    def parser(self) -> ResumeParserFn:
        if self._parser is None:
            # The existing Gemini resume path. Raises LlmNotConfiguredError
            # without a key, which sends the file to the fallback.
            self._parser = default_resume_parser()
        return self._parser

    @property
    def converter(self) -> TextConverterFn:
        if self._converter is None:
            self._converter = self._markitdown_text
        return self._converter

    def _markitdown_text(self, path: Path) -> str:
        if self._markitdown is None:
            from markitdown import MarkItDown  # imported only when there are files

            self._markitdown = MarkItDown(enable_plugins=False)
        # convert_local: a local path only, never a URL fetch.
        return self._markitdown.convert_local(path).text_content or ""

    def _iter_files(self) -> Iterator[Path]:
        """Every non-hidden file under the inbox, in a stable order."""
        for root, dirs, files in os.walk(self.inbox_dir, followlinks=False):
            dirs[:] = sorted(d for d in dirs if not d.startswith("."))
            for name in sorted(files):
                if name.startswith("."):
                    continue  # .gitkeep, .DS_Store
                path = Path(root) / name
                if path.parent == self.inbox_dir and name.lower() == "readme.md":
                    continue  # the inbox's own instructions, not a resume
                yield path

    # ------------------------------------------------------------------

    @staticmethod
    def _to_candidate(
        *,
        resume: ResumeSchema,
        quality: str,
        fallback_reason: Optional[str],
        sha: str,
        text: str,
        path: Path,
        relative: Path,
        source: str,
        method: str,
    ) -> SourcedCandidate:
        folder = relative.parent.as_posix()
        folder_label = "./" if folder == "." else f"{folder}/"

        metadata: Dict[str, Any] = {
            "method": method,
            "evidence": f"File {path.name} in resume inbox ({folder_label})",
            "file_name": path.name,
            "file_modified_at": _iso_utc(path.stat().st_mtime),
            "parse_quality": quality,
        }
        if fallback_reason:
            metadata["fallback_reason"] = fallback_reason
        for key in ("github", "linkedin", "portfolio"):
            value = getattr(resume, key, None)
            if value:
                metadata[key] = value

        return SourcedCandidate(
            source=source,
            source_candidate_id=sha[:16],
            profile_url=None,
            source_metadata=metadata,
            full_name=resume.full_name,
            email=resume.email,
            phone=resume.phone,
            location=resume.location,
            current_company=resume.current_company,
            current_designation=resume.current_designation,
            total_experience=resume.total_experience,
            skills=list(resume.skills or []),
            education=list(resume.education or []),
            certifications=list(resume.certifications or []),
            work_authorization=resume.work_authorization,
            tax_term=resume.tax_term,
            notice_period=resume.notice_period,
            resume_text=text,
        )


# =============================================================================
# Helpers
# =============================================================================


def _source_for(relative: Path) -> Tuple[str, str]:
    """The first folder under the inbox decides the source; the root is DIRECT."""
    if len(relative.parts) < 2:
        return DEFAULT_SOURCE
    return SUBFOLDER_SOURCES.get(relative.parts[0].lower(), DEFAULT_SOURCE)


def _skip_reason(path: Path) -> Optional[str]:
    extension = path.suffix.lower()
    if extension not in SUPPORTED_EXTENSIONS:
        return f"unsupported file type '{extension or '(none)'}'"
    if path.name.startswith("~$"):
        return "office lock file"
    if path.is_symlink():
        return "symbolic link (not followed)"
    try:
        size = path.stat().st_size
    except OSError as exc:
        return f"unreadable ({type(exc).__name__})"
    if size > MAX_FILE_BYTES:
        return f"larger than {MAX_FILE_BYTES // (1024 * 1024)} MB"
    return None


def _strip_pipeline_fields(resume: ResumeSchema) -> ResumeSchema:
    """Provenance belongs to the pipeline; a parse never supplies it."""
    return resume.model_copy(update={"provenance": [], "handle": None})


def _skill_overlap(
    candidate: SourcedCandidate, strategy: SearchStrategy
) -> Tuple[int, int]:
    """(mandatory, preferred) strategy skills this candidate shows."""
    mandatory = [s for s in strategy.mandatory_skills if s and s.strip()]
    preferred = [s for s in strategy.preferred_skills if s and s.strip()]

    if candidate.skills:
        have = {SkillNormalizer.normalize(s) for s in candidate.skills if s}
        return (
            sum(1 for s in mandatory if SkillNormalizer.normalize(s) in have),
            sum(1 for s in preferred if SkillNormalizer.normalize(s) in have),
        )

    # Fallback parses carry no skills; order them by what the text mentions.
    # This only orders retrieval — it never becomes the candidate's skill list.
    text = (candidate.resume_text or "").lower()
    return (
        sum(1 for s in mandatory if _mentions(text, s)),
        sum(1 for s in preferred if _mentions(text, s)),
    )


def _mentions(text: str, term: str) -> bool:
    pattern = rf"(?<![a-z0-9]){re.escape(term.strip().lower())}(?![a-z0-9])"
    return re.search(pattern, text) is not None


def _iso_utc(timestamp: float) -> str:
    return datetime.fromtimestamp(timestamp, tz=timezone.utc).strftime(
        "%Y-%m-%dT%H:%M:%SZ"
    )


# =============================================================================
# Deterministic fallback
# =============================================================================

_EMAIL_RE = re.compile(r"(?<![\w.+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}")

_PHONE_RES = (
    # International with a leading +: "+1 555 010 0100", "+91-98765-43210".
    re.compile(r"(?<![\w+])\+\d{1,3}(?:[ \t.-]?\(?\d{1,5}\)?){2,5}(?!\w)"),
    # North American with separators: "(555) 010-0100", "555.010.0100".
    re.compile(r"(?<![\w(])\(?\d{3}\)?[ \t.-]\d{3}[ \t.-]\d{4}(?!\w)"),
)

_LINKEDIN_RE = re.compile(
    r"(?:https?://)?(?:[a-z]{2,3}\.|www\.)?linkedin\.com/(?:in|pub)/[A-Za-z0-9_%-]+/?",
    re.IGNORECASE,
)

# A profile, not a repository: exactly one path segment after the host. A link
# to someone else's project must not be read as the candidate's account.
_GITHUB_RE = re.compile(
    r"(?:https?://)?(?:www\.)?github\.com/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))/?(?=$|[\s)\]>\"',.;|])",
    re.IGNORECASE,
)

#: github.com paths that are site pages, not people.
_GITHUB_RESERVED = {
    "about", "features", "orgs", "pricing", "settings", "sponsors", "topics",
    "explore", "marketplace", "login", "join", "enterprise", "collections",
}


def fallback_parse(text: str) -> ResumeSchema:
    """
    Extract only what a pattern finds with certainty. Never a name.

    Everything else — skills, experience, employer — stays empty, because a
    regex guess at those would reach the recruiter looking like a fact.
    """
    email_match = _EMAIL_RE.search(text)

    phone = None
    for pattern in _PHONE_RES:
        for match in pattern.finditer(text):
            digits = re.sub(r"\D", "", match.group(0))
            if 10 <= len(digits) <= 15:
                phone = match.group(0).strip()
                break
        if phone:
            break

    linkedin_match = _LINKEDIN_RE.search(text)

    github = None
    for match in _GITHUB_RE.finditer(text):
        if match.group(1).lower() not in _GITHUB_RESERVED:
            github = f"https://github.com/{match.group(1)}"
            break

    return ResumeSchema(
        email=email_match.group(0) if email_match else None,
        phone=phone,
        linkedin=_with_scheme(linkedin_match.group(0)) if linkedin_match else None,
        github=github,
    )


def _with_scheme(url: str) -> str:
    url = url.strip().rstrip("/")
    return url if re.match(r"^https?://", url, re.IGNORECASE) else f"https://{url}"
