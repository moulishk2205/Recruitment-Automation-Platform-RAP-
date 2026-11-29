"""
Public web pages a recruiter imports by URL — source ``WEB``.

A recruiter finds someone on the open web — a personal site, an online résumé,
a PDF CV, a GitHub profile — and pastes up to five links into RAP. This module
reads those pages and turns each one into a candidate that the pipeline then
scores exactly like a sourced one (``RecruitmentOrchestrator.evaluate_candidates``).

Never fetched
-------------
LinkedIn, Monster, Dice, Indeed, Glassdoor, ZipRecruiter and CareerBuilder —
every subdomain, their country domains (``indeed.co.uk``, ``monster.ca``) and
LinkedIn's ``lnkd.in`` shortener — are refused before any request is made, with
``BLOCKED_DOMAIN`` and a note telling the recruiter to open the page in their
own browser, download the resume and use "Upload resumes". A redirect into one
of them is refused the same way, before the hop is requested.

How a page is read
------------------
* **GitHub profiles** (``github.com/<login>``) go through the official REST API
  (``GitHubSource.fetch_profile``), not the HTML page.
* **Everything else** goes through the shared polite Crawlee path
  (``providers/polite_crawler.py``): robots.txt honoured (a disallowed page is
  ``ROBOTS_DISALLOWED`` and is never requested), an honest User-Agent, at most
  two requests at a time and ``WEB_IMPORT_MAX_REQUESTS_PER_MINUTE``, no proxies,
  no impersonation, no retries, no cookies kept between runs. Redirects are
  followed one hop at a time (at most three), so every hop is checked against
  the blocked domains and its own robots.txt. Hosts on private, loopback or
  link-local networks are refused, so a pasted link cannot reach internal
  services. Bodies over 10 MB are refused while downloading.
* **HTML, PDF, DOCX, plain text and Markdown** are converted to text with
  MarkItDown, from the downloaded bytes (MarkItDown itself fetches nothing).
  Anything else is ``UNSUPPORTED_TYPE``.
* **Parsing** is the resume inbox's path (``ResumeTextParser``): the Gemini
  resume parser — "missing stays missing" — cached by sha256 of the text, with
  the deterministic fallback when Gemini is unavailable or slow.
* A page with no identifiable person or résumé content is ``NOT_A_CANDIDATE``.

Provenance: source ``WEB``; ``sourceCandidateId`` = ``sha256(normalised URL)[:16]``;
``sourceUrl`` = the URL as submitted; method ``PUBLIC_PAGE`` (``OFFICIAL_API``
for a GitHub profile, which is what actually happened); evidence
"Imported by a recruiter from <host>".

Budget
------
The backend waits 60s for an import. Fetching gets the overall budget
(``WEB_IMPORT_BUDGET_SECONDS``, default 50) minus a parse reserve, each page
``WEB_IMPORT_URL_TIMEOUT_SECONDS`` (default 15); parsing gets what is left, and
a page whose LLM parse has not finished in time falls back to the deterministic
extractor rather than failing the import.
"""

from __future__ import annotations

import asyncio
import hashlib
import io
import ipaddress
import re
import socket
import time
import zipfile
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import (
    TYPE_CHECKING,
    Any,
    Callable,
    Dict,
    List,
    Optional,
    Protocol,
    Sequence,
    Set,
    Tuple,
    Union,
)
from urllib.parse import parse_qsl, urlencode, urljoin, urlsplit, urlunsplit

import httpx

from core.search_strategy import SearchStrategy
from providers.base import SourcedCandidate
from providers.github_source import GitHubRateLimitError, GitHubSource, profile_login
from providers.polite_crawler import honest_headers, polite_crawl
from providers.resume_inbox_source import (
    MAX_FILE_BYTES,
    PARSE_FALLBACK,
    PARSE_LLM,
    ParsedResume,
    ResumeParserFn,
    ResumeTextParser,
    default_resume_parser,
    fallback_parse,
)
from shared.config import Settings
from shared.logger import get_logger
from shared.schemas import ResumeSchema

if TYPE_CHECKING:  # pragma: no cover - typing only
    from crawlee.crawlers import BasicCrawlingContext, HttpCrawlingContext

logger = get_logger(__name__)

SOURCE_NAME = "WEB"
METHOD_PUBLIC_PAGE = "PUBLIC_PAGE"
METHOD_OFFICIAL_API = "OFFICIAL_API"

_REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CACHE_DIR = _REPO_ROOT / "data" / "cache" / "web_import"

MAX_URLS = 5
#: Same ceiling as the resume inbox: larger than any real résumé.
MAX_PAGE_BYTES = MAX_FILE_BYTES
#: Text handed to the parser. A résumé is a few thousand characters; a page
#: far longer than this is mostly navigation, and the cap bounds LLM cost.
MAX_TEXT_CHARS = 50_000
MAX_REDIRECTS = 3
#: RFC 9309 asks crawlers to follow at least five redirects for robots.txt.
MAX_ROBOTS_REDIRECTS = 5
#: Seconds of the budget kept back for parsing after the fetch phase.
PARSE_RESERVE_SECONDS = 15.0
#: The import's LLM call: one attempt per model, Gemini's minimum deadline.
LLM_TIMEOUT_SECONDS = 10
#: How long past its budget a crawl may run before it is cancelled outright.
_HANG_GRACE_SECONDS = 5.0

# ---- Skip codes (the wire contract) -----------------------------------------
BLOCKED_DOMAIN = "BLOCKED_DOMAIN"
ROBOTS_DISALLOWED = "ROBOTS_DISALLOWED"
FETCH_FAILED = "FETCH_FAILED"
UNSUPPORTED_TYPE = "UNSUPPORTED_TYPE"
NOT_A_CANDIDATE = "NOT_A_CANDIDATE"
PARSE_FAILED = "PARSE_FAILED"

SKIP_CODES = (
    BLOCKED_DOMAIN,
    ROBOTS_DISALLOWED,
    FETCH_FAILED,
    UNSUPPORTED_TYPE,
    NOT_A_CANDIDATE,
    PARSE_FAILED,
)

_REDIRECT_STATUSES = frozenset({301, 302, 303, 307, 308})


# =============================================================================
# Blocked domains
# =============================================================================

#: Never fetched, nor any subdomain of them: LinkedIn and the job boards, whose
#: terms forbid automated access. Resumes from them reach RAP only as files a
#: recruiter downloaded under their own seat ("Upload resumes").
BLOCKED_DOMAINS: Tuple[str, ...] = (
    "linkedin.com",
    "monster.com",
    "dice.com",
    "indeed.com",
    "glassdoor.com",
    "ziprecruiter.com",
    "careerbuilder.com",
)

#: Hosts that are one of the above under another name. Every lnkd.in link is a
#: redirect into LinkedIn.
_BLOCKED_ALIASES: Dict[str, str] = {"lnkd.in": "linkedin.com"}

#: The same boards on country domains: indeed.co.uk, monster.ca, glassdoor.de.
_BLOCKED_BRANDS: Dict[str, str] = {domain.split(".")[0]: domain for domain in BLOCKED_DOMAINS}


def blocked_domain(url_or_host: str) -> Optional[str]:
    """The blocked domain ``url_or_host`` belongs to, or None when it may be fetched."""
    host = _host(url_or_host)
    if not host:
        return None
    for domain in BLOCKED_DOMAINS:
        if host == domain or host.endswith("." + domain):
            return domain
    for alias, domain in _BLOCKED_ALIASES.items():
        if host == alias or host.endswith("." + alias):
            return domain
    # "<brand>.<country suffix>": every label after the brand is a short
    # TLD-like label (indeed.co.uk, monster.ca, www.glassdoor.com.au).
    labels = host.split(".")
    for index, label in enumerate(labels[:-1]):
        domain = _BLOCKED_BRANDS.get(label)
        if domain and all(0 < len(rest) <= 3 for rest in labels[index + 1:]):
            return domain
    return None


def blocked_message(domain: str, *, redirected: bool = False) -> str:
    """What the recruiter is told instead: open it yourself, then upload the file."""
    lead = (
        f"This link redirects to {domain}, which RAP never fetches."
        if redirected
        else f"RAP never fetches {domain} pages."
    )
    return (
        f"{lead} Open the page in your own browser, download the resume, "
        'and add it with "Upload resumes".'
    )


# =============================================================================
# URL identity
# =============================================================================

#: Query parameters that track the visit rather than identify the page.
_TRACKING_PARAM_RE = re.compile(
    r"^(?:utm_[a-z0-9_]+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|ref_src|_hsenc|_hsmi)$",
    re.IGNORECASE,
)


def normalize_url(url: str) -> str:
    """
    One spelling per page, used for the candidate id and for de-duplicating a
    request's URLs.

    Scheme (http and https are the same page), host case, ``www.``, default
    ports, the fragment, a trailing slash and tracking parameters are ignored.
    The path keeps its case and every other query parameter is kept (sorted):
    on many sites ``?user=`` *is* the page, and merging two people's pages
    would be far worse than keeping one page twice.
    """
    parts = urlsplit((url or "").strip())
    host = (parts.hostname or "").lower().rstrip(".")
    if host.startswith("www."):
        host = host[4:]
    try:
        port = parts.port
    except ValueError:
        port = None
    if port is not None and port not in (80, 443):
        host = f"{host}:{port}"
    path = parts.path.rstrip("/") or "/"
    query = urlencode(
        sorted(
            (key, value)
            for key, value in parse_qsl(parts.query, keep_blank_values=True)
            if not _TRACKING_PARAM_RE.match(key)
        )
    )
    return urlunsplit(("https", host, path, query, ""))


def web_candidate_id(url: str) -> str:
    """``sha256(normalised URL)[:16]`` — stable across re-imports of the same page."""
    return hashlib.sha256(normalize_url(url).encode("utf-8")).hexdigest()[:16]


def validate_import_url(url: str) -> Optional[str]:
    """Why ``url`` cannot be imported at all, or None when it is a usable http(s) URL."""
    value = (url or "").strip()
    if not value:
        return "empty URL"
    if len(value) > 2048:
        return "URL longer than 2048 characters"
    parts = urlsplit(value)
    if parts.scheme.lower() not in ("http", "https"):
        return "only http and https URLs can be imported"
    if not parts.hostname:
        return "URL has no host"
    if parts.username or parts.password:
        # RAP never signs in anywhere; a URL carrying a login is refused.
        return "URLs with embedded credentials are not accepted"
    try:
        parts.port
    except ValueError:
        return "URL has an invalid port"
    return None


# =============================================================================
# Fetching
# =============================================================================


@dataclass(frozen=True)
class SkippedUrl:
    """A URL that produced no candidate, and why — the reason is shown to the recruiter."""

    url: str
    code: str
    reason: str


@dataclass(frozen=True)
class FetchedPage:
    url: str
    #: Where the body actually came from, after redirects.
    final_url: str
    status: int
    content_type: Optional[str]
    body: bytes
    #: When RAP retrieved it (UTC, ISO-8601).
    fetched_at: str


FetchResult = Union[FetchedPage, SkippedUrl]


class PageFetcher(Protocol):
    """The fetch seam. Production uses Crawlee; tests inject pages."""

    async def fetch(
        self, urls: Sequence[str], timeout_seconds: float
    ) -> Dict[str, FetchResult]: ...


class PageFetchError(Exception):
    """A fetch refused or failed for a reason that is safe to show a recruiter."""

    def __init__(self, code: str, reason: str) -> None:
        super().__init__(reason)
        self.code = code
        self.reason = reason


def _guarded_http_client(
    user_agent: str,
    *,
    max_bytes: int,
    allow_private_networks: bool,
    robots_timeout_seconds: float,
    deadline: Optional[float] = None,
):
    """
    Crawlee's Impit client, made safe for URLs a person typed in.

    * Redirects are not followed by the client: the crawl handler sees each
      3xx and decides (blocked domain? robots.txt for the new host?).
    * Every request is checked before it is sent: http(s) only, never a
      blocked domain, never a private / loopback / link-local address.
    * The body is streamed and refused once it passes ``max_bytes``.
    * robots.txt redirects (RFC 9309: follow up to five) are followed here,
      hop by hop, under the same checks.
    * No request outlives ``deadline`` (``time.monotonic()``): every timeout
      is clamped to it, so the import answers inside the backend's timeout.
    """
    from datetime import timedelta

    from crawlee.http_clients import HttpCrawlingResult, ImpitHttpClient

    def clamp(timeout: Optional[timedelta]) -> Optional[timedelta]:
        if deadline is None:
            return timeout
        remaining = deadline - time.monotonic()
        if remaining <= 0.05:
            raise PageFetchError(FETCH_FAILED, _TIME_LIMIT_REASON)
        limit = timedelta(seconds=remaining)
        return limit if timeout is None or timeout > limit else timeout

    class _BufferedResponse:
        """A fully read response, conforming to Crawlee's ``HttpResponse`` protocol."""

        def __init__(self, http_version: str, status_code: int, headers: Any, body: bytes) -> None:
            self._http_version = http_version
            self._status_code = status_code
            self._headers = headers
            self._body = body

        @property
        def http_version(self) -> str:
            return self._http_version

        @property
        def status_code(self) -> int:
            return self._status_code

        @property
        def headers(self):
            return self._headers

        async def read(self) -> bytes:
            return self._body

        async def read_stream(self):
            yield self._body

    class GuardedImpitHttpClient(ImpitHttpClient):
        def __init__(self) -> None:
            super().__init__(
                browser=None,
                headers=honest_headers(user_agent, _PAGE_ACCEPT),
                follow_redirects=False,
                persist_cookies_per_session=False,
            )
            #: Request URLs that answered 429: the site asked us to slow down.
            self.rate_limited: Set[str] = set()

        async def crawl(self, request, *, session=None, proxy_info=None, statistics=None, timeout=None):
            await check_fetchable(request.url, allow_private_networks=allow_private_networks)
            timeout = clamp(timeout)
            async with self.stream(
                request.url,
                method=request.method,
                headers=dict(request.headers) if request.headers else {},
                payload=request.payload,
                session=session,
                proxy_info=proxy_info,
                timeout=timeout,
            ) as response:
                declared = (response.headers.get("content-length") or "").strip()
                if declared.isdigit() and int(declared) > max_bytes:
                    raise PageFetchError(FETCH_FAILED, _too_large(max_bytes))
                body = bytearray()
                async for chunk in response.read_stream():
                    body.extend(chunk)
                    if len(body) > max_bytes:
                        raise PageFetchError(FETCH_FAILED, _too_large(max_bytes))
                buffered = _BufferedResponse(
                    response.http_version, response.status_code, response.headers, bytes(body)
                )
            if buffered.status_code == 429:
                self.rate_limited.add(request.url)
            if statistics:
                statistics.register_status_code(buffered.status_code)
            request.loaded_url = request.url
            return HttpCrawlingResult(http_response=buffered)

        async def send_request(
            self,
            url,
            *,
            method="GET",
            headers=None,
            payload=None,
            session=None,
            proxy_info=None,
            timeout=None,
        ):
            # Crawlee fetches robots.txt through here. A refused hop raises,
            # which Crawlee logs and treats as "no robots.txt"; the page itself
            # is then still checked on its own.
            current = url
            for _ in range(MAX_ROBOTS_REDIRECTS + 1):
                await check_fetchable(current, allow_private_networks=allow_private_networks)
                response = await super().send_request(
                    current,
                    method=method,
                    headers=headers,
                    payload=payload,
                    session=session,
                    proxy_info=proxy_info,
                    timeout=clamp(timeout or timedelta(seconds=robots_timeout_seconds)),
                )
                location = response.headers.get("location")
                if response.status_code not in _REDIRECT_STATUSES or not location:
                    return response
                current = urljoin(current, location)
            raise PageFetchError(FETCH_FAILED, "Too many redirects for robots.txt.")

    return GuardedImpitHttpClient()


_PAGE_ACCEPT = (
    "text/html,application/xhtml+xml,application/pdf,"
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document,"
    "text/plain;q=0.9,text/markdown;q=0.9"
)


async def check_fetchable(url: str, *, allow_private_networks: bool = False) -> None:
    """
    Raise ``PageFetchError`` unless ``url`` may be requested.

    http(s) only; never a blocked domain; and unless ``allow_private_networks``
    (tests against a loopback server), every address the host resolves to
    must be a public one. A link to 127.0.0.1, 10.x, 169.254.169.254 (cloud
    metadata) or a name resolving there is refused.
    """
    parts = urlsplit(url)
    if parts.scheme.lower() not in ("http", "https") or not parts.hostname:
        raise PageFetchError(FETCH_FAILED, "Only http and https pages can be fetched.")
    domain = blocked_domain(url)
    if domain:
        raise PageFetchError(BLOCKED_DOMAIN, blocked_message(domain))
    if allow_private_networks:
        return

    host = parts.hostname
    try:
        addresses = [ipaddress.ip_address(host)]
    except ValueError:
        try:
            infos = await asyncio.get_running_loop().getaddrinfo(
                host, parts.port or (443 if parts.scheme.lower() == "https" else 80),
                type=socket.SOCK_STREAM,
            )
        except OSError as exc:
            raise PageFetchError(
                FETCH_FAILED, "The site's address could not be found."
            ) from exc
        addresses = []
        for info in infos:
            try:
                addresses.append(ipaddress.ip_address(str(info[4][0]).split("%")[0]))
            except ValueError:
                continue
        if not addresses:
            raise PageFetchError(FETCH_FAILED, "The site's address could not be found.")

    for address in addresses:
        mapped = getattr(address, "ipv4_mapped", None)
        if not (mapped or address).is_global:
            raise PageFetchError(
                FETCH_FAILED,
                "The link points to a private or internal network address; RAP only reads public pages.",
            )


_TIME_LIMIT_REASON = "The page did not load within the import's time limit."


def _too_large(max_bytes: int) -> str:
    return f"The page is larger than {max_bytes // (1024 * 1024)} MB."


class CrawleePageFetcher:
    """
    Fetches recruiter-submitted pages with one polite Crawlee run.

    Every outcome is per URL: a ``FetchedPage``, or a ``SkippedUrl`` saying
    why not (blocked redirect, robots.txt, HTTP error, timeout, too large).
    """

    def __init__(
        self,
        user_agent: Optional[str] = None,
        *,
        max_requests_per_minute: Optional[float] = None,
        max_concurrency: int = 2,
        url_timeout_seconds: Optional[float] = None,
        max_bytes: int = MAX_PAGE_BYTES,
        max_redirects: int = MAX_REDIRECTS,
        allow_private_networks: bool = False,
    ) -> None:
        self._user_agent = user_agent or Settings.SOURCING_USER_AGENT
        self._max_rpm = (
            max_requests_per_minute
            if max_requests_per_minute is not None
            else Settings.WEB_IMPORT_MAX_REQUESTS_PER_MINUTE
        )
        self._max_concurrency = max(1, max_concurrency)
        self._url_timeout = (
            url_timeout_seconds
            if url_timeout_seconds is not None
            else Settings.WEB_IMPORT_URL_TIMEOUT_SECONDS
        )
        self._max_bytes = max_bytes
        self._max_redirects = max_redirects
        self._allow_private = allow_private_networks

    async def fetch(
        self, urls: Sequence[str], timeout_seconds: float
    ) -> Dict[str, FetchResult]:
        from crawlee import Request

        results: Dict[str, FetchResult] = {}
        if not urls:
            return results

        budget = max(1.0, timeout_seconds)
        deadline = time.monotonic() + budget
        #: Request URL -> the submitted URL it serves (a redirect hop maps back).
        origin_of: Dict[str, str] = {url: url for url in urls}
        client = _guarded_http_client(
            self._user_agent,
            max_bytes=self._max_bytes,
            allow_private_networks=self._allow_private,
            robots_timeout_seconds=self._url_timeout,
            deadline=deadline,
        )

        def origin_for(context_or_url: Any) -> str:
            if isinstance(context_or_url, str):
                return origin_of.get(context_or_url, context_or_url)
            data = context_or_url.request.user_data
            return str(data.get("origin") or origin_of.get(context_or_url.request.url) or context_or_url.request.url)

        async def handle(context: "HttpCrawlingContext") -> None:
            origin = origin_for(context)
            hops = int(context.request.user_data.get("hops") or 0)
            response = context.http_response
            status = response.status_code

            if status in _REDIRECT_STATUSES:
                location = response.headers.get("location")
                if not location:
                    results[origin] = SkippedUrl(
                        origin, FETCH_FAILED, f"The site answered HTTP {status} without saying where to."
                    )
                    return
                target = urljoin(context.request.url, location)
                domain = blocked_domain(target)
                if domain:
                    results[origin] = SkippedUrl(
                        origin, BLOCKED_DOMAIN, blocked_message(domain, redirected=True)
                    )
                    return
                if validate_import_url(target):
                    results[origin] = SkippedUrl(
                        origin, FETCH_FAILED, "The page redirects to an address RAP cannot fetch."
                    )
                    return
                if hops >= self._max_redirects:
                    results[origin] = SkippedUrl(
                        origin, FETCH_FAILED, f"The page redirected more than {self._max_redirects} times."
                    )
                    return
                origin_of[target] = origin
                await context.add_requests(
                    [
                        Request.from_url(
                            target,
                            user_data={"origin": origin, "hops": hops + 1},
                            always_enqueue=True,
                        )
                    ]
                )
                return

            results[origin] = FetchedPage(
                url=origin,
                final_url=context.request.url,
                status=status,
                content_type=response.headers.get("content-type"),
                body=await response.read(),
                fetched_at=_utc_now(),
            )

        async def skipped(url: str, reason: str) -> None:
            origin = origin_for(url)
            if str(reason) == "robots_txt":
                results[origin] = SkippedUrl(
                    origin,
                    ROBOTS_DISALLOWED,
                    "The site's robots.txt does not allow automated access to this page. "
                    'Open it in your own browser and use "Upload resumes" for the resume.',
                )
            else:
                results[origin] = SkippedUrl(origin, FETCH_FAILED, f"The page was skipped ({reason}).")

        async def failed(context: "BasicCrawlingContext", error: Exception) -> None:
            origin = origin_for(context)
            code, reason = _failure_reason(error, self._url_timeout)
            if code == FETCH_FAILED and "did not load" in reason and time.monotonic() >= deadline - 0.5:
                reason = _TIME_LIMIT_REASON
            if context.request.url in client.rate_limited:
                code, reason = FETCH_FAILED, "The site asked RAP to slow down (HTTP 429). Try again later."
            results[origin] = SkippedUrl(origin, code, reason)

        try:
            # The deadline is enforced inside the crawl (clamped timeouts, then
            # Crawlee's stop()). wait_for is only a last resort for a hang:
            # cancelling a Crawlee run can leave its worker tasks behind.
            await asyncio.wait_for(
                polite_crawl(
                    [
                        Request.from_url(url, user_data={"origin": url, "hops": 0}, always_enqueue=True)
                        for url in urls
                    ],
                    handle,
                    user_agent=self._user_agent,
                    domains=[h for h in (urlsplit(u).hostname for u in urls) if h],
                    max_requests_per_minute=self._max_rpm,
                    max_requests=len(urls) * (self._max_redirects + 1),
                    max_concurrency=self._max_concurrency,
                    request_timeout_seconds=self._url_timeout,
                    navigation_timeout_seconds=self._url_timeout,
                    # No retries: a failed page is reported, not hammered.
                    max_request_retries=0,
                    accept=_PAGE_ACCEPT,
                    http_client=client,
                    on_skipped=skipped,
                    on_failed=failed,
                    queue_alias="web-import",
                    stop_after_seconds=budget,
                ),
                timeout=budget + _HANG_GRACE_SECONDS,
            )
        except asyncio.TimeoutError:
            logger.warning("web import crawl overran its budget; cancelled")
        except Exception as exc:  # noqa: BLE001 — a crawler fault loses pages, not the import
            logger.warning(
                "web import crawl failed", extra={"error_type": type(exc).__name__}
            )

        for url in urls:
            if url not in results:
                if url in client.rate_limited or any(
                    origin_of.get(u) == url for u in client.rate_limited
                ):
                    reason = "The site asked RAP to slow down (HTTP 429). Try again later."
                elif time.monotonic() >= deadline - 0.5:
                    reason = _TIME_LIMIT_REASON
                else:
                    reason = "The page could not be fetched."
                results[url] = SkippedUrl(url, FETCH_FAILED, reason)
        return results


def _failure_reason(error: BaseException, url_timeout: float) -> Tuple[str, str]:
    """A recruiter-readable reason for a failed fetch. Never the raw exception text."""
    from crawlee.errors import HttpStatusCodeError

    for exc in _error_chain(error):
        if isinstance(exc, PageFetchError):
            return exc.code, exc.reason
        if isinstance(exc, HttpStatusCodeError):
            return FETCH_FAILED, f"The site answered HTTP {exc.status_code}."
        # impit's own TimeoutException can surface while the body streams.
        if isinstance(exc, (asyncio.TimeoutError, TimeoutError)) or "timeout" in type(exc).__name__.lower():
            return FETCH_FAILED, f"The page did not load within {int(url_timeout)} seconds."
    return FETCH_FAILED, f"The page could not be fetched ({type(error).__name__})."


def _error_chain(error: BaseException) -> List[BaseException]:
    chain: List[BaseException] = []
    current: Optional[BaseException] = error
    while current is not None and current not in chain and len(chain) < 10:
        chain.append(current)
        current = (
            getattr(current, "wrapped_exception", None)
            or current.__cause__
            or current.__context__
        )
    return chain


# =============================================================================
# Page -> text
# =============================================================================

_MIME_EXTENSIONS: Dict[str, str] = {
    "text/html": ".html",
    "application/xhtml+xml": ".html",
    "text/plain": ".txt",
    "text/markdown": ".md",
    "text/x-markdown": ".md",
    "application/pdf": ".pdf",
    "application/x-pdf": ".pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
}
#: Types servers send when they do not say what a file is.
_GENERIC_MIMES = frozenset(
    {
        "",
        "application/octet-stream",
        "binary/octet-stream",
        "application/download",
        "application/x-download",
        "application/force-download",
    }
)
_PATH_EXTENSIONS: Dict[str, str] = {
    ".html": ".html",
    ".htm": ".html",
    ".pdf": ".pdf",
    ".docx": ".docx",
    ".txt": ".txt",
    ".md": ".md",
}
SUPPORTED_TYPES_NOTE = "RAP reads web pages, PDF, DOCX, plain text and Markdown."


def page_extension(page: FetchedPage) -> Tuple[Optional[str], str]:
    """(converter extension, declared media type). The extension is None when unsupported."""
    mime = (page.content_type or "").split(";")[0].strip().lower()
    if mime in _MIME_EXTENSIONS:
        return _MIME_EXTENSIONS[mime], mime
    if mime in _GENERIC_MIMES:
        suffix = Path(urlsplit(page.final_url).path).suffix.lower()
        if suffix in _PATH_EXTENSIONS:
            return _PATH_EXTENSIONS[suffix], mime
        return _sniff(page.body), mime
    return None, mime


def _sniff(body: bytes) -> Optional[str]:
    head = body[:1024].lstrip().lower()
    if head.startswith(b"%pdf-"):
        return ".pdf"
    if head.startswith((b"<!doctype html", b"<html")):
        return ".html"
    if body[:4] == b"PK\x03\x04":
        try:
            with zipfile.ZipFile(io.BytesIO(body)) as archive:
                if "word/document.xml" in archive.namelist():
                    return ".docx"
        except zipfile.BadZipFile:
            return None
    return None


def _charset(content_type: Optional[str]) -> Optional[str]:
    match = re.search(r"charset\s*=\s*\"?([\w.:-]+)", content_type or "", re.IGNORECASE)
    return match.group(1) if match else None


#: (body, extension, charset) -> text.
PageConverterFn = Callable[[bytes, str, Optional[str]], str]


class MarkItDownConverter:
    """Downloaded bytes -> text with MarkItDown. Converts what it is given; fetches nothing."""

    def __init__(self) -> None:
        self._markitdown = None

    def __call__(self, body: bytes, extension: str, charset: Optional[str]) -> str:
        from markitdown import MarkItDown, StreamInfo

        if self._markitdown is None:
            self._markitdown = MarkItDown(enable_plugins=False)
        # No url= in the StreamInfo: it would select site-specific converters.
        info = StreamInfo(extension=extension, charset=charset)
        return self._markitdown.convert_stream(io.BytesIO(body), stream_info=info).text_content or ""


# =============================================================================
# Is it a person?
# =============================================================================

#: Headings a résumé or professional profile has and most other pages do not.
_RESUME_SECTION_RE = re.compile(
    r"(?<![a-z])(experience|employment|work history|education|skills|projects|"
    r"certifications?|summary|objective|r[eé]sum[eé]|curriculum vitae)(?![a-z])",
    re.IGNORECASE,
)


def _resume_sections(text: str) -> Set[str]:
    found = set()
    for match in _RESUME_SECTION_RE.finditer(text):
        word = match.group(1).lower().replace("é", "e")
        found.add("certification" if word.startswith("certification") else word)
    return found


def identifies_a_candidate(parsed: ParsedResume, text: str) -> bool:
    """
    True when the page shows an identifiable person with professional content.

    An LLM parse needs a name, email or phone plus something to evaluate
    (skills, title, employer, experience, education, certifications). The
    fallback extracts no name and no skills, so it needs a contact detail plus
    at least two résumé sections in the text — an email address on a company
    contact page is not a candidate.
    """
    resume = parsed.resume
    if parsed.quality == PARSE_LLM:
        identity = any(_present(v) for v in (resume.full_name, resume.email, resume.phone))
        substance = any(
            _present(v)
            for v in (
                resume.skills,
                resume.current_designation,
                resume.current_company,
                resume.education,
                resume.certifications,
            )
        ) or resume.total_experience is not None
        return identity and substance
    contact = any(_present(v) for v in (resume.email, resume.phone, resume.linkedin, resume.github))
    return contact and len(_resume_sections(text)) >= 2


def _present(value: Any) -> bool:
    if isinstance(value, str):
        return bool(value.strip())
    if isinstance(value, (list, tuple)):
        return any(_present(v) for v in value)
    return value is not None


# =============================================================================
# The source
# =============================================================================


@dataclass
class WebImport:
    """What one import read: candidates, the URLs that produced none, and how."""

    candidates: List[SourcedCandidate] = field(default_factory=list)
    skipped: List[SkippedUrl] = field(default_factory=list)
    #: Submitted URL -> the candidate id it produced.
    imported: Dict[str, str] = field(default_factory=dict)
    #: True when any candidate's fields came from the LLM (fresh or cached).
    used_llm: bool = False


class WebPageSource:
    """Candidates from public pages a recruiter chose (``POST /v1/import-urls``)."""

    NAME = SOURCE_NAME

    def __init__(
        self,
        fetcher: Optional[PageFetcher] = None,
        parser: Optional[ResumeParserFn] = None,
        converter: Optional[PageConverterFn] = None,
        github: Optional[GitHubSource] = None,
        cache_dir: Optional[Any] = None,
        budget_seconds: Optional[float] = None,
        clock: Optional[Callable[[], float]] = None,
    ) -> None:
        """
        Parameters
        ----------
        fetcher:
            Defaults to ``CrawleePageFetcher``; tests inject pages.
        parser:
            Resume text -> ResumeSchema. Defaults to the Gemini resume path with
            a tight per-call budget; tests inject a scripted parser.
        converter:
            Bytes -> text. Defaults to MarkItDown.
        github:
            Used for GitHub profile URLs. Tests inject one on a mock transport.
        """
        self._fetcher = fetcher
        self._parser = parser
        self._converter = converter or MarkItDownConverter()
        self._github = github
        self._cache_dir = Path(cache_dir) if cache_dir else DEFAULT_CACHE_DIR
        self._budget = (
            budget_seconds if budget_seconds is not None else Settings.WEB_IMPORT_BUDGET_SECONDS
        )
        self._clock = clock or time.monotonic

    @property
    def fetcher(self) -> PageFetcher:
        if self._fetcher is None:
            self._fetcher = CrawleePageFetcher()
        return self._fetcher

    @property
    def parser(self) -> ResumeParserFn:
        if self._parser is None:
            # One attempt per model at Gemini's minimum deadline: the backend
            # is waiting on this import.
            self._parser = default_resume_parser(
                timeout_seconds=LLM_TIMEOUT_SECONDS, max_retries=1
            )
        return self._parser

    @property
    def github(self) -> GitHubSource:
        if self._github is None:
            self._github = GitHubSource()
        return self._github

    # ------------------------------------------------------------------

    async def read(self, urls: Sequence[str], strategy: SearchStrategy) -> WebImport:
        """
        Read up to ``MAX_URLS`` pages; one candidate or one skip reason per URL.

        URLs that name the same page (``normalize_url``) are read once.
        """
        deadline = self._clock() + max(1.0, self._budget)
        unique: List[str] = []
        seen: Set[str] = set()
        for url in urls:
            key = normalize_url(url)
            if key not in seen:
                seen.add(key)
                unique.append(url.strip())

        outcome: Dict[str, Union[SourcedCandidate, SkippedUrl]] = {}
        pages: List[str] = []
        profiles: List[Tuple[str, str]] = []
        for url in unique[:MAX_URLS]:
            domain = blocked_domain(url)
            if domain:
                outcome[url] = SkippedUrl(url, BLOCKED_DOMAIN, blocked_message(domain))
                continue
            login = profile_login(url)
            if login:
                profiles.append((url, login))
            else:
                pages.append(url)

        fetch_budget = max(1.0, deadline - self._clock() - PARSE_RESERVE_SECONDS)
        text_parser = ResumeTextParser(
            parser=lambda text: self.parser(text), cache_dir=self._cache_dir, label="web import"
        )

        fetched, github_results = await asyncio.gather(
            self.fetcher.fetch(pages, fetch_budget) if pages else _no_pages(),
            self._read_profiles(profiles, strategy, self._clock() + fetch_budget),
        )
        outcome.update(github_results)

        page_results = await asyncio.gather(
            *(
                self._read_page(url, fetched.get(url), text_parser, deadline)
                for url in pages
            )
        )
        outcome.update(zip(pages, page_results))

        result = WebImport()
        for url in unique[:MAX_URLS]:
            item = outcome[url]
            if isinstance(item, SkippedUrl):
                result.skipped.append(item)
            else:
                result.candidates.append(item)
                result.imported[url] = item.source_candidate_id
        # From what each candidate actually used: an abandoned LLM call that
        # finishes in the background must not relabel a fallback parse.
        result.used_llm = any(
            c.source_metadata.get("parse_quality") == PARSE_LLM for c in result.candidates
        )

        logger.info(
            "web import read",
            extra={
                "urls": len(unique),
                "candidates": len(result.candidates),
                "skipped": len(result.skipped),
                "skip_codes": sorted({s.code for s in result.skipped}),
                **text_parser.counts,
            },
        )
        return result

    # ------------------------------------------------------------------

    async def _read_page(
        self,
        url: str,
        fetched: Optional[FetchResult],
        text_parser: ResumeTextParser,
        deadline: float,
    ) -> Union[SourcedCandidate, SkippedUrl]:
        if fetched is None:
            return SkippedUrl(url, FETCH_FAILED, "The page could not be fetched.")
        if isinstance(fetched, SkippedUrl):
            return fetched

        extension, mime = page_extension(fetched)
        if extension is None:
            kind = f"a '{mime}' file" if mime else "a file of an unknown type"
            return SkippedUrl(url, UNSUPPORTED_TYPE, f"The link is {kind}. {SUPPORTED_TYPES_NOTE}")

        try:
            text = await asyncio.wait_for(
                asyncio.to_thread(
                    self._converter, fetched.body, extension, _charset(fetched.content_type)
                ),
                timeout=max(1.0, deadline - self._clock()),
            )
        except asyncio.TimeoutError:
            return SkippedUrl(url, PARSE_FAILED, "Extracting the page's text took too long.")
        except Exception as exc:  # noqa: BLE001 — a broken file is this URL's problem only
            return SkippedUrl(
                url, PARSE_FAILED, f"The page's text could not be extracted ({type(exc).__name__})."
            )

        text = (text or "").strip()
        if not text:
            return SkippedUrl(
                url,
                PARSE_FAILED,
                "No text could be extracted from the page (a scanned PDF needs OCR first).",
            )
        truncated = len(text) > MAX_TEXT_CHARS
        text = text[:MAX_TEXT_CHARS]

        sha = hashlib.sha256(text.encode("utf-8")).hexdigest()
        try:
            parsed = await asyncio.wait_for(
                asyncio.to_thread(text_parser.parse, text, sha),
                timeout=max(0.5, deadline - self._clock()),
            )
        except asyncio.TimeoutError:
            # The LLM is still working; its result lands in the cache for next
            # time. This import uses the deterministic fallback.
            parsed = ParsedResume(fallback_parse(text), PARSE_FALLBACK, "TimeoutError")
            text_parser.counts["fallback"] += 1
        except Exception as exc:  # noqa: BLE001
            logger.warning("web import parse failed", extra={"error_type": type(exc).__name__})
            return SkippedUrl(url, PARSE_FAILED, f"The page could not be parsed ({type(exc).__name__}).")

        # The deterministic fallback reads contact details but never names or
        # skills. For a single page a recruiter chose, saving that as a nameless,
        # skill-less candidate is noise; a retry once Gemini recovers reads it
        # properly (and an LLM result that finished late is already cached).
        if parsed.quality == PARSE_FALLBACK and not (parsed.resume.full_name or "").strip():
            return SkippedUrl(
                url,
                PARSE_FAILED,
                "The AI resume reader is busy right now, so this page could not be read "
                "properly. Try again in a minute.",
            )

        if not identifies_a_candidate(parsed, text):
            return SkippedUrl(
                url,
                NOT_A_CANDIDATE,
                "No identifiable person or résumé content was found on this page.",
            )

        return self._page_candidate(url, fetched, parsed, text, mime, truncated)

    def _page_candidate(
        self,
        url: str,
        page: FetchedPage,
        parsed: ParsedResume,
        text: str,
        mime: str,
        truncated: bool,
    ) -> SourcedCandidate:
        resume: ResumeSchema = parsed.resume
        metadata: Dict[str, Any] = {
            "method": METHOD_PUBLIC_PAGE,
            "evidence": f"Imported by a recruiter from {_display_host(url)}",
            "content_type": mime or None,
            "parse_quality": parsed.quality,
        }
        if page.final_url != url:
            metadata["final_url"] = page.final_url
        if parsed.fallback_reason:
            metadata["fallback_reason"] = parsed.fallback_reason
        if truncated:
            metadata["text_truncated"] = True
        for key in ("github", "linkedin", "portfolio"):
            value = getattr(resume, key, None)
            if value:
                metadata[key] = value

        return SourcedCandidate(
            source=SOURCE_NAME,
            source_candidate_id=web_candidate_id(url),
            profile_url=url,
            retrieved_at=page.fetched_at,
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

    async def _read_profiles(
        self,
        profiles: Sequence[Tuple[str, str]],
        strategy: SearchStrategy,
        deadline: float,
    ) -> Dict[str, Union[SourcedCandidate, SkippedUrl]]:
        """GitHub profile URLs, through the official API (one at a time, within the fetch budget)."""
        results: Dict[str, Union[SourcedCandidate, SkippedUrl]] = {}
        for url, login in profiles:
            remaining = deadline - self._clock()
            if remaining <= 0.5:
                results[url] = SkippedUrl(url, FETCH_FAILED, _TIME_LIMIT_REASON)
                continue
            try:
                candidate = await asyncio.wait_for(
                    self.github.fetch_profile(login, strategy),
                    timeout=min(Settings.WEB_IMPORT_URL_TIMEOUT_SECONDS, remaining),
                )
            except GitHubRateLimitError:
                results[url] = SkippedUrl(
                    url,
                    FETCH_FAILED,
                    "GitHub's API rate limit was reached. Try again later "
                    "(a GITHUB_TOKEN raises the limit).",
                )
                continue
            except (asyncio.TimeoutError, httpx.HTTPError) as exc:
                results[url] = SkippedUrl(
                    url, FETCH_FAILED, f"GitHub's API could not be reached ({type(exc).__name__})."
                )
                continue

            if candidate is None:
                results[url] = SkippedUrl(
                    url, FETCH_FAILED, f"GitHub has no public user profile '{login}'."
                )
                continue
            if not any(
                _present(v)
                for v in (candidate.headline, candidate.current_company, candidate.skills)
            ):
                results[url] = SkippedUrl(
                    url,
                    NOT_A_CANDIDATE,
                    "The GitHub profile has no public bio, company or repositories to evaluate.",
                )
                continue

            metadata = dict(candidate.source_metadata or {})
            metadata.update(
                {
                    "method": METHOD_OFFICIAL_API,
                    "evidence": (
                        f"Imported by a recruiter from {_display_host(url)} "
                        f"(GitHub REST API, @{metadata.get('handle') or login})"
                    ),
                    "github": metadata.get("github") or candidate.profile_url,
                }
            )
            results[url] = candidate.model_copy(
                update={
                    "source": SOURCE_NAME,
                    "source_candidate_id": web_candidate_id(url),
                    "profile_url": url,
                    "retrieved_at": _utc_now(),
                    "source_metadata": metadata,
                }
            )
        return results


async def _no_pages() -> Dict[str, FetchResult]:
    return {}


def _host(value: str) -> str:
    text = (value or "").strip()
    if "://" not in text:
        text = f"http://{text}"
    try:
        host = urlsplit(text).hostname or ""
    except ValueError:
        return ""
    return host.lower().rstrip(".")


def _display_host(url: str) -> str:
    host = _host(url)
    return host[4:] if host.startswith("www.") else host


def _utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
