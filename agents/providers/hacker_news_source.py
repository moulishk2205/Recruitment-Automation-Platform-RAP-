"""
Hacker News candidate source — "Ask HN: Who wants to be hired?" threads.

Once a month Hacker News's ``whoishiring`` account opens a thread in which
people looking for work post a short profile they wrote themselves: location,
remote, relocation, technologies, a résumé link and an email. Posting there is
an explicit invitation to be contacted about work, which is what makes it a
fair source: the candidate published it for exactly this purpose.

How it is read
--------------
1. **Thread discovery** uses the official Algolia HN Search API — one request,
   filtered to titles starting "Ask HN: Who wants to be hired?" (the loose
   query also returns the "Who is hiring?" job-ad threads).
2. **Thread pages** are fetched with Crawlee's ``HttpCrawler`` through the
   shared polite path (``providers/polite_crawler.py``): robots.txt honoured,
   including its Crawl-delay (30s on HN at the time of writing); an honest
   User-Agent (``SOURCING_USER_AGENT``); one request at a time and at most
   ``HN_MAX_REQUESTS_PER_MINUTE``; no proxies, no browser or TLS fingerprint
   impersonation, no session rotation, no retry-on-block. Crawlee keeps its
   queue in memory, so nothing is written into the repo.
3. **Parsing** uses Scrapling and keeps top-level comments only (indent 0).
   Replies are recruiters or conversation, never candidates.
4. **Caching**: parsed posts are cached per thread at
   ``data/cache/hn/<thread_id>.json`` for ``HN_CACHE_TTL_HOURS`` (default 6),
   so repeat runs make no requests at all.

Because of the crawl delay a cold run takes about 30s per page — roughly 90s
for three threads — so this provider declares its own router timeout
(``HN_TIMEOUT_SECONDS``) instead of the router's 25s default.

What is extracted
-----------------
Only what the post states: location, remote, relocation, technologies, résumé
URL, email (de-obfuscated from "[at]"/"(at)"/" at " forms), GitHub / LinkedIn /
personal-site links, years of experience *if stated*, and a real name *only* if
the post has an explicit "Name:" line. Otherwise ``full_name`` stays None and
the HN username is carried as ``source_metadata.handle``. Nothing is guessed.
"""

from __future__ import annotations

import asyncio
import json
import os
import re
import unicodedata
import weakref
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import (
    Any,
    Callable,
    Dict,
    List,
    Optional,
    Protocol,
    Sequence,
    Set,
    Tuple,
)
from urllib.parse import urljoin, urlparse

import httpx

from core.search_strategy import SearchStrategy
from providers.base import CandidateSource, SourcedCandidate
from providers.polite_crawler import polite_crawl
from shared.config import Settings
from shared.logger import get_logger

logger = get_logger(__name__)

_REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CACHE_DIR = _REPO_ROOT / "data" / "cache" / "hn"

ALGOLIA_THREADS_URL = (
    "https://hn.algolia.com/api/v1/search_by_date"
    "?tags=story,author_whoishiring&query=who%20wants%20to%20be%20hired&hitsPerPage=20"
)
THREAD_TITLE_PREFIX = "Ask HN: Who wants to be hired?"
HN_BASE_URL = "https://news.ycombinator.com/"
HN_ITEM_URL = HN_BASE_URL + "item?id={id}"

#: Bump when the cached shape changes, to force a refetch.
CACHE_VERSION = 1

#: A thread younger than this is "the current month" and keeps the short TTL.
CURRENT_THREAD_DAYS = 35

#: One HN page load at a time per event loop (see _load_threads).
_LOAD_LOCKS: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Lock]" = (
    weakref.WeakKeyDictionary()
)


def _load_lock() -> asyncio.Lock:
    loop = asyncio.get_running_loop()
    lock = _LOAD_LOCKS.get(loop)
    if lock is None:
        lock = _LOAD_LOCKS[loop] = asyncio.Lock()
    return lock
THREADS_CACHE_FILE = "threads.json"

#: Safety cap on "More" pagination. A busy month is three or four pages.
MAX_PAGES_PER_THREAD = 10

DEFAULT_TIMEOUT_SECONDS = 20.0

#: thread ids -> {thread_id: [page html, ...]} in page order.
ThreadPages = Dict[str, List[str]]


class ThreadPageFetcher(Protocol):
    """The fetch seam. Production uses Crawlee; tests inject fixture pages."""

    async def fetch(self, thread_ids: Sequence[str]) -> ThreadPages: ...


# =============================================================================
# Provider
# =============================================================================


class HackerNewsSource(CandidateSource):
    """Candidates from the monthly "Ask HN: Who wants to be hired?" threads."""

    NAME = "HACKER_NEWS"
    REQUIRES_CREDENTIALS = False

    def __init__(
        self,
        threads: Optional[int] = None,
        cache_dir: Optional[os.PathLike] = None,
        cache_ttl_hours: Optional[float] = None,
        user_agent: Optional[str] = None,
        http_client: Optional[httpx.AsyncClient] = None,
        page_fetcher: Optional[ThreadPageFetcher] = None,
        clock: Optional[Callable[[], datetime]] = None,
        timeout_seconds: Optional[float] = None,
    ) -> None:
        """
        Parameters
        ----------
        http_client:
            Used for the Algolia thread lookup. Injected in tests; no network.
        page_fetcher:
            Fetches thread pages. Defaults to ``CrawleeThreadFetcher``; tests
            inject fixture HTML.
        clock:
            Returns "now" (UTC). Injected in tests to exercise the cache TTL.
        """
        self._threads = max(1, threads if threads is not None else Settings.HN_THREADS)
        self._cache_dir = Path(cache_dir) if cache_dir else DEFAULT_CACHE_DIR
        self._ttl = timedelta(
            hours=cache_ttl_hours
            if cache_ttl_hours is not None
            else Settings.HN_CACHE_TTL_HOURS
        )
        self._user_agent = user_agent or Settings.SOURCING_USER_AGENT
        self._http_client = http_client
        self._fetcher = page_fetcher or CrawleeThreadFetcher(
            user_agent=self._user_agent,
            max_requests_per_minute=Settings.HN_MAX_REQUESTS_PER_MINUTE,
        )
        self._clock = clock or (lambda: datetime.now(timezone.utc))
        #: Read by the router: a cold run waits out HN's robots.txt crawl delay.
        self.timeout_seconds = (
            timeout_seconds if timeout_seconds is not None else Settings.HN_TIMEOUT_SECONDS
        )

    @property
    def configured(self) -> bool:
        # Public threads; no credential to be missing.
        return True

    # ------------------------------------------------------------------

    async def search(self, strategy: SearchStrategy) -> List[SourcedCandidate]:
        if not strategy.is_searchable():
            return []

        threads = await self._latest_threads()
        if not threads:
            logger.info("no 'who wants to be hired' threads found", extra={"provider": self.NAME})
            return []

        cached = await self._load_threads(threads)

        candidates: List[Tuple[Tuple, SourcedCandidate]] = []
        for thread in threads:
            entry = cached.get(thread["id"])
            if not entry:
                continue
            for post in entry.get("posts") or []:
                try:
                    ranked = self._candidate_for(post, thread, entry, strategy)
                except Exception as exc:  # noqa: BLE001 — one odd post must not lose the thread
                    logger.warning(
                        "Skipping unparseable HN post",
                        extra={"provider": self.NAME, "error_type": type(exc).__name__},
                    )
                    continue
                if ranked is not None:
                    candidates.append(ranked)

        # One person, one record: someone who posts every month keeps only
        # their newest post, which carries their current details.
        newest: Dict[str, Tuple[Tuple, SourcedCandidate]] = {}
        for rank, candidate in candidates:
            handle = candidate.source_metadata.get("handle") or candidate.source_candidate_id
            kept = newest.get(handle)
            if kept is None or (rank[2], rank) > (kept[0][2], kept[0]):
                newest[handle] = (rank, candidate)

        ordered = sorted(newest.values(), key=lambda pair: pair[0], reverse=True)
        results = [c for _, c in ordered[: strategy.max_results_per_provider]]

        logger.info(
            "provider search completed",
            extra={
                "provider": self.NAME,
                "threads": len(threads),
                "matched": len(newest),
                "returned": len(results),
            },
        )
        return results

    async def refresh_cache(self) -> int:
        """
        Load every current thread into the page cache without a search.

        Run in the background so a recruiter's sourcing run reads warm pages
        instead of waiting out robots.txt's crawl delay. Returns the number of
        threads now cached.
        """
        threads = await self._latest_threads()
        return len(await self._load_threads(threads)) if threads else 0

    # ------------------------------------------------------------------
    # Thread discovery (Algolia) and page cache
    # ------------------------------------------------------------------

    async def _latest_threads(self) -> List[Dict[str, Any]]:
        """The latest K "who wants to be hired" threads, newest first."""
        cache_file = self._cache_dir / THREADS_CACHE_FILE
        cached = self._read_json(cache_file)
        if cached and self._fresh(cached.get("fetched_at")) and cached.get("threads"):
            hits = cached["threads"]
        else:
            payload = await self._get_json(ALGOLIA_THREADS_URL)
            hits = [
                {
                    "id": str(hit.get("objectID")),
                    "title": (hit.get("title") or "").strip(),
                    "created_at": hit.get("created_at"),
                }
                for hit in (payload or {}).get("hits") or []
                if isinstance(hit, dict)
                and str(hit.get("objectID") or "").isdigit()
                and (hit.get("title") or "").strip().startswith(THREAD_TITLE_PREFIX)
            ]
            hits.sort(key=lambda h: h.get("created_at") or "", reverse=True)
            self._write_json(
                cache_file,
                {"version": CACHE_VERSION, "fetched_at": _iso(self._clock()), "threads": hits},
            )
        return hits[: self._threads]

    async def _get_json(self, url: str) -> Dict[str, Any]:
        owns_client = self._http_client is None
        client = self._http_client or httpx.AsyncClient(timeout=DEFAULT_TIMEOUT_SECONDS)
        try:
            response = await client.get(
                url,
                headers={"Accept": "application/json", "User-Agent": self._user_agent},
            )
            response.raise_for_status()
            return response.json()
        finally:
            if owns_client:
                await client.aclose()

    async def _load_threads(self, threads: Sequence[Dict[str, Any]]) -> Dict[str, Dict[str, Any]]:
        """Fresh cache entries, plus one polite crawl for every thread missing or stale."""
        # One crawl at a time per process: a sourcing run that arrives during a
        # background refresh waits for it and then reads the warm cache, rather
        # than fetching the same pages again.
        async with _load_lock():
            return await self._load_threads_locked(threads)

    async def _load_threads_locked(
        self, threads: Sequence[Dict[str, Any]]
    ) -> Dict[str, Dict[str, Any]]:
        entries: Dict[str, Dict[str, Any]] = {}
        stale: List[str] = []
        for thread in threads:
            entry = self._read_json(self._thread_cache_file(thread["id"]))
            if (
                entry
                and entry.get("version") == CACHE_VERSION
                and self._fresh(entry.get("fetched_at"), self._ttl_for(thread))
            ):
                entries[thread["id"]] = entry
            else:
                stale.append(thread["id"])

        if stale:
            pages = await self._fetcher.fetch(stale)
            fetched_at = _iso(self._clock())
            for thread in threads:
                tid = thread["id"]
                if tid not in stale:
                    continue
                html_pages = pages.get(tid) or []
                if not html_pages:
                    # Not cached: an empty result must not hide the thread for TTL hours.
                    logger.warning(
                        "HN thread could not be fetched",
                        extra={"provider": self.NAME, "thread_id": tid},
                    )
                    continue
                posts: List[Dict[str, Any]] = []
                seen: Set[str] = set()
                for html in html_pages:
                    for post in parse_thread_page(html):
                        if post["comment_id"] not in seen:
                            seen.add(post["comment_id"])
                            posts.append(post)
                entry = {
                    "version": CACHE_VERSION,
                    "thread_id": tid,
                    "title": thread.get("title"),
                    "url": HN_ITEM_URL.format(id=tid),
                    "fetched_at": fetched_at,
                    "pages": len(html_pages),
                    "posts": posts,
                }
                self._write_json(self._thread_cache_file(tid), entry)
                entries[tid] = entry

        logger.info(
            "HN threads loaded",
            extra={"provider": self.NAME, "cached": len(threads) - len(stale), "fetched": len(stale)},
        )
        return entries

    def _thread_cache_file(self, thread_id: str) -> Path:
        # Thread ids are numeric; anything else never reaches the filesystem.
        return self._cache_dir / f"{int(thread_id)}.json"

    def _ttl_for(self, thread: Dict[str, Any]) -> timedelta:
        """
        The current month's thread still gains posts, so it uses the short TTL.
        Older months are effectively closed; refetching all of them every few
        hours only made fresh runs wait out the crawl delay for unchanged pages.
        """
        created = _parse_iso(thread.get("created_at"))
        if created is None or self._clock() - created < timedelta(days=CURRENT_THREAD_DAYS):
            return self._ttl
        return max(self._ttl, timedelta(hours=Settings.HN_ARCHIVE_CACHE_TTL_HOURS))

    def _fresh(self, fetched_at: Optional[str], ttl: Optional[timedelta] = None) -> bool:
        stamp = _parse_iso(fetched_at)
        return stamp is not None and self._clock() - stamp < (ttl or self._ttl)

    @staticmethod
    def _read_json(path: Path) -> Optional[Dict[str, Any]]:
        try:
            with path.open("r", encoding="utf-8") as handle:
                data = json.load(handle)
            return data if isinstance(data, dict) else None
        except (OSError, ValueError):
            return None

    @staticmethod
    def _write_json(path: Path, data: Dict[str, Any]) -> None:
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            tmp = path.with_suffix(".tmp")
            with tmp.open("w", encoding="utf-8") as handle:
                json.dump(data, handle, ensure_ascii=False)
            tmp.replace(path)
        except OSError as exc:
            # A read-only disk costs a refetch next time, not this run.
            logger.warning("HN cache write failed", extra={"error_type": type(exc).__name__})

    # ------------------------------------------------------------------
    # Filtering, ranking, mapping
    # ------------------------------------------------------------------

    def _candidate_for(
        self,
        post: Dict[str, Any],
        thread: Dict[str, Any],
        entry: Dict[str, Any],
        strategy: SearchStrategy,
    ) -> Optional[Tuple[Tuple, SourcedCandidate]]:
        text = post.get("text") or ""
        fields = extract_post_fields(text, post.get("links") or [])

        if not _location_allowed(fields, text, strategy):
            return None

        filter_terms = _dedupe(list(strategy.mandatory_skills) + list(strategy.keywords))
        if not filter_terms:
            filter_terms = list(strategy.job_titles)
        if not any(_mentions(text, term) for term in filter_terms):
            return None

        rank_terms = _dedupe(
            list(strategy.mandatory_skills)
            + list(strategy.preferred_skills)
            + list(strategy.keywords)
        ) or filter_terms
        matched = [term for term in rank_terms if _mentions(text, term)]

        wanted_cities = [_city(loc) for loc in strategy.locations if _city(loc)]
        wanted_states = [_state(loc) for loc in strategy.locations if _state(loc)]
        location = fields.get("location") or ""
        # Staffing roles are mostly on-site, so where someone is decides which
        # posts make the capped shortlist: same city, then same state, then
        # willing to relocate (or remote, when the role allows it).
        if any(_mentions(location, city) for city in wanted_cities):
            location_tier = 3
        elif any(_mentions(location, state) for state in wanted_states):
            location_tier = 2
        elif _is_yes(fields.get("relocate")) or (
            strategy.remote_acceptable and _is_yes(fields.get("remote"))
        ):
            location_tier = 1
        else:
            location_tier = 0

        author = post.get("author") or ""
        comment_id = str(post["comment_id"])

        skills = list(fields.get("technologies") or [])
        lowered = {s.lower() for s in skills}
        skills += [term for term in matched if term.lower() not in lowered]

        candidate = SourcedCandidate(
            source=self.NAME,
            source_candidate_id=comment_id,
            profile_url=HN_ITEM_URL.format(id=comment_id),
            # When RAP actually retrieved the page — a cached read is not a retrieval.
            retrieved_at=entry.get("fetched_at") or _iso(self._clock()),
            source_metadata={
                "method": "PUBLIC_PAGE",
                "evidence": f"{_thread_label(thread)}, comment by {author}",
                "handle": author or None,
                "thread_id": thread["id"],
                "posted_at": post.get("posted_at"),
                "resume_url": fields.get("resume_url"),
                "remote": fields.get("remote"),
                "relocate": fields.get("relocate"),
                "github": fields.get("github"),
                "linkedin": fields.get("linkedin"),
                "portfolio": fields.get("portfolio"),
            },
            full_name=fields.get("name"),
            email=fields.get("email"),
            location=location or None,
            total_experience=fields.get("years"),
            skills=skills,
            resume_text=text,
        )
        rank = (location_tier, len(matched), post.get("posted_at") or "")
        return rank, candidate


# =============================================================================
# Crawlee fetcher
# =============================================================================


_crawl_locks: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Lock]" = (
    weakref.WeakKeyDictionary()
)


def _crawl_lock() -> asyncio.Lock:
    """One HN crawl at a time per event loop: concurrent runs must not add up past the crawl delay."""
    loop = asyncio.get_running_loop()
    lock = _crawl_locks.get(loop)
    if lock is None:
        lock = _crawl_locks[loop] = asyncio.Lock()
    return lock


class CrawleeThreadFetcher:
    """
    Fetches thread pages (and their "More" pages) with one Crawlee run.

    Every call builds a fresh crawler over a fresh in-memory queue and drops the
    queue afterwards, so a second run in the same process refetches instead of
    being deduplicated against the first.
    """

    def __init__(
        self,
        user_agent: str,
        max_requests_per_minute: float = 2,
        max_pages_per_thread: int = MAX_PAGES_PER_THREAD,
        request_timeout_seconds: float = 30.0,
        base_url: str = HN_BASE_URL,
    ) -> None:
        self._user_agent = user_agent
        self._base_url = base_url
        self._max_rpm = max(0.1, float(max_requests_per_minute))
        self._max_pages = max_pages_per_thread
        self._request_timeout = request_timeout_seconds
        #: Requests robots.txt disallowed in the last run (reported, never forced).
        self.skipped: List[str] = []

    async def fetch(self, thread_ids: Sequence[str]) -> ThreadPages:
        async with _crawl_lock():
            return await self._crawl(thread_ids)

    async def _crawl(self, thread_ids: Sequence[str]) -> ThreadPages:
        # Imported here: Crawlee is only needed when a page is actually fetched.
        from crawlee import Request
        from crawlee.crawlers import HttpCrawlingContext

        pages: Dict[str, Dict[int, str]] = {tid: {} for tid in thread_ids}
        self.skipped = []

        async def handle(context: HttpCrawlingContext) -> None:
            thread_id = str(context.request.user_data.get("thread_id"))
            page = int(context.request.user_data.get("page") or 1)
            html = (await context.http_response.read()).decode("utf-8", errors="replace")
            pages.setdefault(thread_id, {})[page] = html

            next_url = next_page_url(html, context.request.url)
            if next_url and page < self._max_pages:
                await context.add_requests(
                    [Request.from_url(next_url, user_data={"thread_id": thread_id, "page": page + 1})]
                )

        async def skipped(url: str, reason: str) -> None:
            self.skipped.append(url)
            logger.warning("HN page skipped", extra={"url": url, "reason": str(reason)})

        # robots.txt (and its Crawl-delay), honest User-Agent, one request at a
        # time, no proxy or impersonation: see providers/polite_crawler.py.
        await polite_crawl(
            [
                Request.from_url(
                    urljoin(self._base_url, f"item?id={tid}"),
                    user_data={"thread_id": tid, "page": 1},
                )
                for tid in thread_ids
            ],
            handle,
            user_agent=self._user_agent,
            domains=[urlparse(self._base_url).hostname],
            max_requests_per_minute=self._max_rpm,
            max_requests=len(thread_ids) * self._max_pages,
            max_concurrency=1,
            request_timeout_seconds=self._request_timeout,
            max_request_retries=1,
            on_skipped=skipped,
            queue_alias="hn",
        )

        result: ThreadPages = {}
        for tid, by_page in pages.items():
            # A thread whose first page failed is incomplete; report it as not fetched.
            if 1 in by_page:
                result[tid] = [by_page[p] for p in sorted(by_page)]
        return result


# =============================================================================
# Parsing (pure functions; tested against fixture HTML)
# =============================================================================


def parse_thread_page(html: str) -> List[Dict[str, Any]]:
    """Top-level comments of one thread page: id, author, posted_at, text, links."""
    from scrapling.parser import Selector

    selector = Selector(_mark_paragraphs(html))
    posts: List[Dict[str, Any]] = []
    for row in selector.css("tr.comtr"):
        indent = row.css("td.ind")
        if not indent or indent[0].attrib.get("indent") != "0":
            continue  # a reply

        comment_id = (row.attrib.get("id") or "").strip()
        author = row.css(".hnuser::text").get()
        commtext = row.css(".commtext")
        if not comment_id.isdigit() or not author or not commtext:
            continue  # deleted or flagged

        age = row.css(".age")
        posts.append(
            {
                "comment_id": comment_id,
                "author": str(author).strip(),
                "posted_at": _parse_age(age[0].attrib.get("title") if age else None),
                "text": _clean_text(
                    str(commtext[0].get_all_text(separator="", valid_values=False))
                ),
                "links": [
                    str(a.attrib.get("href"))
                    for a in commtext[0].css("a")
                    if a.attrib.get("href")
                ],
            }
        )
    return posts


def next_page_url(html: str, base_url: str) -> Optional[str]:
    """The thread's "More" link, if the comments continue on another page."""
    from scrapling.parser import Selector

    more = Selector(html).css("a.morelink")
    href = more[0].attrib.get("href") if more else None
    return urljoin(base_url, str(href)) if href else None


def _mark_paragraphs(html: str) -> str:
    # HN separates paragraphs with <p>. Marking them with a newline lets the
    # text be read without a separator, so inline links and <i> do not split lines.
    return re.sub(r"(?i)<(p|br|pre)(?=[\s>/])", r"\n<\1", html)


def _clean_text(text: str) -> str:
    lines = [line.strip() for line in text.replace("\r", "").split("\n")]
    out: List[str] = []
    for line in lines:
        if line or (out and out[-1]):
            out.append(line)
    return "\n".join(out).strip()


def _parse_age(title: Optional[str]) -> Optional[str]:
    # HN: title="2026-10-01T15:12:03 1790871123" — ISO (UTC, no zone) then epoch.
    if not title:
        return None
    stamp = _parse_iso(title.split()[0])
    return _iso(stamp) if stamp else None


# =============================================================================
# Field extraction
# =============================================================================

_LABELS: Sequence[Tuple[str, str]] = (
    ("relocate", r"willing\s+to\s+relocate|open\s+to\s+relocation|relocation|relocate"),
    ("location", r"location|based\s+in"),
    ("remote", r"remote(?:\s+(?:work|ok|okay|only))?"),
    ("technologies", r"technologies|technology|tech\s*stack|tech|stack|skills"),
    ("resume", r"r[eé]sum[eé]\s*/\s*cv|r[eé]sum[eé]|cv"),
    ("email", r"e-?mail|contact"),
    ("name", r"(?:full\s+)?name"),
    ("experience", r"years\s+of\s+experience|experience|yoe"),
    ("github", r"github"),
    ("linkedin", r"linkedin"),
    ("website", r"website|portfolio|personal\s+(?:site|website)|homepage|blog"),
)
_LABEL_RE = re.compile(
    r"(?:^|(?<=[\s|•·,;(\[]))(?:"
    + "|".join(f"(?P<{name}>{pattern})" for name, pattern in _LABELS)
    + r")\s*\??\s*:",
    re.IGNORECASE | re.MULTILINE,
)

_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(?:\.[A-Za-z0-9\-]+)*\.[A-Za-z]{2,}")
_URL_RE = re.compile(r"https?://[^\s<>()\"']+", re.IGNORECASE)
_YEARS_RE = re.compile(
    r"(\d{1,2}(?:\.\d)?)\s*\+?\s*(?:years?|yrs?)\b(?:\s+of)?"
    r"(?:\s+(?:professional|industry|work|working|software|engineering|development|dev|hands-on))*"
    r"\s+(?:experience|exp\b)",
    re.IGNORECASE,
)
_NAME_RE = re.compile(r"^[^\W\d_][\w'.\-]*(?:\s+[^\W\d_][\w'.\-]*){1,3}$", re.UNICODE)


def extract_post_fields(text: str, links: Sequence[str] = ()) -> Dict[str, Any]:
    """Everything the post itself states. Absent stays absent."""
    fields = _labelled_fields(text)
    hrefs = [u for u in links if u and u.lower().startswith(("http://", "https://"))]
    # Bare URLs in the text, minus the ones HN shortened for display ("...").
    shown = [
        u.rstrip(".,;)")
        for u in _URL_RE.findall(text)
        if not u.endswith("...") and not any(h.startswith(u.rstrip(".,;)")) for h in hrefs)
    ]
    urls = _dedupe(hrefs + shown)

    result: Dict[str, Any] = {
        "location": _short(fields.get("location")),
        "remote": _short(fields.get("remote")),
        "relocate": _short(fields.get("relocate")),
        "technologies": _split_technologies(fields.get("technologies")),
        "email": _find_email(fields.get("email"), links, text),
        "name": _explicit_name(fields.get("name")),
        "years": _stated_years(fields.get("experience"), text),
    }

    result["github"] = _github_url(urls)
    result["linkedin"] = _linkedin_url(urls)
    result["resume_url"] = _resolve_url(fields.get("resume"), urls)

    taken = {result["github"], result["linkedin"], result["resume_url"]}
    website = _resolve_url(fields.get("website"), urls)
    portfolio = website if website and website not in taken else None
    if portfolio is None:
        for url in urls:
            host = _host(url)
            if url in taken or not host or _is_platform_host(host):
                continue
            portfolio = url
            break
    result["portfolio"] = portfolio
    return result


def _labelled_fields(text: str) -> Dict[str, str]:
    """
    "Label: value" pairs, whether the post puts one per line or runs them
    together in one paragraph ("Location: Austin Remote: Yes ...").
    """
    matches = list(_LABEL_RE.finditer(text))
    fields: Dict[str, str] = {}
    for index, match in enumerate(matches):
        label = match.lastgroup
        end = matches[index + 1].start() if index + 1 < len(matches) else len(text)
        chunk = text[match.end():end]
        lines = [line.strip() for line in chunk.split("\n")]
        value = lines[0] if lines else ""
        if not value:
            # "Résumé/CV:" with the link on the next line.
            value = next((line for line in lines[1:] if line), "")
        value = value.strip(" \t|-–—")
        if label and value and label not in fields:
            fields[label] = value
    return fields


def _short(value: Optional[str], limit: int = 160) -> Optional[str]:
    if not value:
        return None
    value = value.strip()
    return value[:limit] if value else None


#: Words that open a prose fragment rather than a technology name.
_PROSE_STARTS = frozenset(
    {"and", "or", "to", "with", "plus", "some", "mostly", "mainly", "also",
     "heavy", "focus", "experience", "including", "etc", "but", "a", "the"}
)


def _split_technologies(value: Optional[str]) -> List[str]:
    if not value:
        return []
    items = re.split(r"\s*[,;|•·]\s*|\s+and\s+", value)
    out: List[str] = []
    seen: Set[str] = set()
    for item in items:
        item = item.strip(" .\t")
        # Free-text lists carry prose fragments ("to a lesser degree", "heavy
        # focus on back-end systems"); a technology name is at most three words.
        if len(item.split()) > 3 or item.split(" ")[0].lower() in _PROSE_STARTS:
            continue
        if 0 < len(item) <= 40 and item.lower() not in seen:
            seen.add(item.lower())
            out.append(item)
    return out[:40]


def deobfuscate_email(value: str) -> str:
    """Undo "[at]", "(at)", " at ", "[dot]", " dot " obfuscation."""
    v = value
    v = re.sub(r"\s*[\[({<]\s*at\s*[\])}>]\s*", "@", v, flags=re.IGNORECASE)
    v = re.sub(r"\s*[\[({<]\s*dot\s*[\])}>]\s*", ".", v, flags=re.IGNORECASE)
    v = re.sub(r"\s+at\s+", "@", v, flags=re.IGNORECASE)
    v = re.sub(r"\s+dot\s+", ".", v, flags=re.IGNORECASE)
    return v


def _find_email(field: Optional[str], links: Sequence[str], text: str) -> Optional[str]:
    for link in links:
        if link.lower().startswith("mailto:"):
            match = _EMAIL_RE.search(link[len("mailto:"):])
            if match:
                return match.group(0)
    if field:
        match = _EMAIL_RE.search(deobfuscate_email(field))
        if match:
            return match.group(0)
    # Only plain addresses outside the Email line — " at " in prose is not an email.
    match = _EMAIL_RE.search(text)
    return match.group(0) if match else None


def _explicit_name(value: Optional[str]) -> Optional[str]:
    if not value:
        return None
    value = value.strip().strip(".")
    if "@" in value or "://" in value or not _NAME_RE.match(value):
        return None
    return value


def _stated_years(field: Optional[str], text: str) -> Optional[float]:
    """Years of experience only when the post states them."""
    match = _YEARS_RE.search(field or "") or _YEARS_RE.search(text)
    if not match and field:
        # "Experience: 8 years" / "YOE: 8+"
        match = re.match(r"\s*(\d{1,2}(?:\.\d)?)\s*\+?\s*(?:years?|yrs?)?\s*$", field)
    if match:
        years = float(match.group(1))
        if 0 < years <= 50:
            return years
    return None


def _host(url: str) -> str:
    try:
        return (urlparse(url).hostname or "").lower()
    except ValueError:
        return ""


def _host_is(url: str, domain: str) -> bool:
    host = _host(url)
    return host == domain or host.endswith("." + domain)


def _is_platform_host(host: str) -> bool:
    return any(
        host == d or host.endswith("." + d)
        for d in ("github.com", "linkedin.com", "ycombinator.com", "news.ycombinator.com")
    )


def _github_url(urls: Sequence[str]) -> Optional[str]:
    for url in urls:
        if _host(url) in ("github.com", "www.github.com"):
            parts = [p for p in urlparse(url).path.split("/") if p]
            if parts and re.fullmatch(r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})", parts[0]):
                return f"https://github.com/{parts[0]}"
    return None


def _linkedin_url(urls: Sequence[str]) -> Optional[str]:
    # linkedin.com only — never an HN, GitHub or other URL.
    for url in urls:
        if _host_is(url, "linkedin.com") and re.search(r"/(in|pub)/", urlparse(url).path):
            return url.split("?")[0]
    return None


def _resolve_url(value: Optional[str], urls: Sequence[str]) -> Optional[str]:
    """The URL a labelled line points at, using the link href when HN truncated the text."""
    if not value:
        return None
    match = _URL_RE.search(value)
    if not match:
        return None
    shown = match.group(0).rstrip(".,;)")
    prefix = shown[:-3] if shown.endswith("...") else shown
    for url in urls:
        if url.startswith(prefix):
            return url
    return None if shown.endswith("...") else shown


# =============================================================================
# Location and skill matching
# =============================================================================

US_STATES = (
    "Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado",
    "Connecticut", "Delaware", "Florida", "Georgia", "Hawaii", "Idaho",
    "Illinois", "Indiana", "Iowa", "Kansas", "Kentucky", "Louisiana", "Maine",
    "Maryland", "Massachusetts", "Michigan", "Minnesota", "Mississippi",
    "Missouri", "Montana", "Nebraska", "Nevada", "New Hampshire", "New Jersey",
    "New Mexico", "New York", "North Carolina", "North Dakota", "Ohio",
    "Oklahoma", "Oregon", "Pennsylvania", "Rhode Island", "South Carolina",
    "South Dakota", "Tennessee", "Texas", "Utah", "Vermont", "Virginia",
    "Washington", "West Virginia", "Wisconsin", "Wyoming",
)
US_STATE_CODES = (
    "AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO "
    "MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC"
).split()
US_CITIES = (
    "New York City", "NYC", "Brooklyn", "Manhattan", "San Francisco", "SF",
    "Bay Area", "Silicon Valley", "Oakland", "Berkeley", "San Jose", "Palo Alto",
    "Mountain View", "Sunnyvale", "Los Angeles", "San Diego", "Irvine", "Seattle",
    "Bellevue", "Redmond", "Portland", "Austin", "Dallas", "Houston",
    "San Antonio", "Denver", "Boulder", "Boston", "Somerville", "Chicago",
    "Atlanta", "Miami", "Orlando", "Tampa", "Philadelphia", "Pittsburgh",
    "Phoenix", "Salt Lake City", "Minneapolis", "Detroit", "Ann Arbor",
    "Raleigh", "Durham", "Charlotte", "Nashville", "Columbus", "Cleveland",
    "Cincinnati", "Indianapolis", "Kansas City", "St. Louis", "Saint Louis",
    "Baltimore", "Washington DC", "Washington, D.C.", "Sacramento", "Las Vegas",
    "Albuquerque", "Honolulu", "New Orleans", "Milwaukee", "Madison", "Boise",
    "Tucson", "Jersey City", "Hoboken", "Providence", "New Haven",
)
#: A state code next to one of these is a country code ("Bangalore, IN").
NON_US_PLACES = (
    "Canada", "Mexico", "Brazil", "Argentina", "Colombia", "Chile", "Peru",
    "UK", "United Kingdom", "England", "Scotland", "Ireland", "Germany",
    "France", "Spain", "Portugal", "Italy", "Netherlands", "Belgium",
    "Switzerland", "Austria", "Poland", "Czech", "Czechia", "Sweden", "Norway",
    "Denmark", "Finland", "Estonia", "Latvia", "Lithuania", "Ukraine",
    "Romania", "Bulgaria", "Serbia", "Croatia", "Greece", "Turkey", "Israel",
    "Egypt", "Nigeria", "Kenya", "South Africa", "India", "Pakistan",
    "Bangladesh", "Sri Lanka", "Nepal", "China", "Japan", "Korea", "Taiwan",
    "Vietnam", "Thailand", "Malaysia", "Singapore", "Indonesia", "Philippines",
    "Australia", "New Zealand", "Europe", "EU", "UAE", "Dubai",
    "Toronto", "Vancouver", "Montreal", "Ottawa", "Calgary", "Waterloo",
    "London", "Berlin", "Munich", "Paris", "Amsterdam", "Madrid", "Barcelona",
    "Lisbon", "Dublin", "Warsaw", "Krakow", "Prague", "Vienna", "Zurich",
    "Stockholm", "Copenhagen", "Oslo", "Helsinki", "Tallinn", "Kyiv",
    "Bucharest", "Budapest", "Athens", "Istanbul", "Tel Aviv", "Bangalore",
    "Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai", "Karachi",
    "Lahore", "Tokyo", "Seoul", "Sydney", "Melbourne", "Auckland", "Lagos",
    "Nairobi", "Sao Paulo", "Buenos Aires", "Bogota", "Medellin", "Tbilisi",
    "Batumi", "Azerbaijan", "Armenia", "Kazakhstan", "Belarus", "Russia",
    "Moldova", "Hungary", "Slovakia", "Slovenia", "Bosnia", "Montenegro",
    "Albania", "Iceland", "Luxembourg", "Cyprus", "Malta", "Morocco",
    "Tunisia", "Ghana", "Uganda", "Rwanda", "Ethiopia", "Uruguay", "Ecuador",
    "Venezuela", "Costa Rica", "Guatemala", "Iran", "Jordan", "Lebanon",
    "Saudi Arabia", "Qatar", "Cambodia", "Jakarta", "Manila", "Bangkok",
    "Hanoi", "Ho Chi Minh", "Kuala Lumpur", "Dhaka", "Kathmandu", "Colombo",
    "Cairo", "Kolkata", "Noida", "Gurgaon", "Gurugram", "Islamabad",
    "Shanghai", "Beijing", "Shenzhen", "Hong Kong", "Taipei", "Osaka",
    "Kyoto", "Brisbane", "Perth", "Adelaide", "Wellington", "Johannesburg",
    "Cape Town", "Edinburgh", "Glasgow", "Hamburg", "Frankfurt", "Rotterdam",
    "Brussels", "Geneva", "Milan", "Rome", "Porto", "Riga", "Vilnius",
    "Belgrade", "Zagreb", "Sofia", "Lviv", "Yerevan", "Baku", "Almaty",
    "Montevideo", "Guadalajara", "Monterrey",
)

_US_EXPLICIT_RE = re.compile(r"(?<![A-Za-z])(?:USA|U\.S\.A\.?|U\.S\.|US)(?![A-Za-z])")
_UNITED_STATES_RE = re.compile(r"united\s+states", re.IGNORECASE)
_US_STATE_RE = re.compile(r"\b(?:" + "|".join(re.escape(s) for s in US_STATES) + r")\b", re.IGNORECASE)
_US_CODE_RE = re.compile(r"(?<![A-Za-z])(?:" + "|".join(US_STATE_CODES) + r")(?![A-Za-z])")
_US_CITY_RE = re.compile(
    r"(?<![A-Za-z])(?:"
    + "|".join(re.escape(c) for c in US_CITIES if not c.isupper())
    + r")(?![A-Za-z])",
    re.IGNORECASE,
)
# "SF" and "NYC" only in capitals; lowercase "sf" is not a place.
_US_CITY_CODE_RE = re.compile(
    r"(?<![A-Za-z])(?:" + "|".join(c for c in US_CITIES if c.isupper()) + r")(?![A-Za-z])"
)
_PLACELESS_RE = re.compile(
    r"\b(?:remote|remotely|anywhere|worldwide|global|globally|flexible|open|only|"
    r"fully|full|time|digital|nomad|n/?a|none|any|location|timezone|time\s*zones?|"
    r"utc|gmt|est|edt|cst|cdt|mst|mdt|pst|pdt|et|ct|mt|pt|or|and|to|in|the|a)\b"
)
_NON_US_RE = re.compile(
    r"(?<![A-Za-z])(?:" + "|".join(re.escape(p) for p in NON_US_PLACES) + r")(?![A-Za-z])",
    re.IGNORECASE,
)


def is_us_location(value: Optional[str]) -> bool:
    """
    True when a location string names somewhere in the US.

    An explicit US mention or a major US city settles it. A state name or code
    counts only when nothing non-US is named: "IN", "CA" and "DE" are also
    country codes ("Bangalore, IN"), and Georgia is also a country
    ("Tbilisi, Georgia"), so a bare "Georgia" is not taken as the state.
    """
    if not value:
        return False
    text = _ascii(value)
    if mentions_us(text) or _US_CITY_RE.search(text) or _US_CITY_CODE_RE.search(text):
        return True
    if _NON_US_RE.search(text):
        return False
    states = {m.group(0).lower() for m in _US_STATE_RE.finditer(text)}
    if states - {"georgia"}:
        return True
    return bool(_US_CODE_RE.search(text))


def _is_placeless(value: Optional[str]) -> bool:
    """A location that names no place: empty, "Remote", "Anywhere", a time zone."""
    if not value:
        return True
    rest = _PLACELESS_RE.sub(" ", _ascii(value).lower())
    return not re.sub(r"[\W_\d]+", "", rest)


def mentions_us(text: Optional[str]) -> bool:
    """An explicit mention of the US anywhere ("US citizen", "Remote (USA only)")."""
    if not text:
        return False
    return bool(_US_EXPLICIT_RE.search(text) or _UNITED_STATES_RE.search(text))


def _location_allowed(fields: Dict[str, Any], text: str, strategy: SearchStrategy) -> bool:
    location = fields.get("location") or ""
    remote = _affirmative(fields.get("remote"))
    wanted = [loc for loc in strategy.locations if loc and not re.match(r"\s*remote\b", loc, re.I)]

    if not wanted or any(is_us_location(loc) for loc in wanted):
        # US requirement: US-located, or remote with an explicit US mention
        # and no other place named ("Remote: Yes (US only)"). Someone located
        # abroad who mentions US time-zone overlap is not US-located.
        if is_us_location(location):
            return True
        return remote is True and _is_placeless(location) and mentions_us(text)

    # A non-US requirement: the requested place, or remote when the role allows it.
    if any(_mentions(location, _city(loc)) for loc in wanted if _city(loc)):
        return True
    return bool(strategy.remote_acceptable and remote is True)


def _affirmative(value: Optional[str]) -> Optional[bool]:
    if not value:
        return None
    return not re.match(r"\s*(?:no\b|not\b|nope|n/a|none|onsite|on-site)", value, re.IGNORECASE)


def _city(location: str) -> str:
    return (location or "").split(",")[0].strip()


def _state(location: str) -> str:
    """The state part of "Austin, TX" / "Austin, Texas"; empty when absent."""
    parts = [p.strip() for p in (location or "").split(",")]
    return parts[1] if len(parts) > 1 else ""


def _is_yes(value: Optional[str]) -> bool:
    return bool(value) and str(value).strip().lower().startswith("yes")


#: Spellings that mean the same skill in free text.
_SKILL_ALIASES: Dict[str, Sequence[str]] = {
    "postgresql": ("PostgreSQL", "Postgres", "psql"),
    "postgres": ("PostgreSQL", "Postgres"),
    "go": ("Go", "Golang"),
    "golang": ("Go", "Golang"),
    "node.js": ("Node.js", "NodeJS", "Node"),
    "nodejs": ("Node.js", "NodeJS", "Node"),
    "javascript": ("JavaScript", "JS"),
    "typescript": ("TypeScript", "TS"),
    "kubernetes": ("Kubernetes", "k8s"),
    "aws": ("AWS", "Amazon Web Services"),
    "gcp": ("GCP", "Google Cloud"),
    ".net": (".NET", "dotnet"),
    "c#": ("C#", "csharp"),
    "react": ("React", "React.js", "ReactJS"),
}
_TERM_CACHE: Dict[str, "re.Pattern[str]"] = {}


def _term_pattern(term: str) -> "re.Pattern[str]":
    key = term.strip().lower()
    cached = _TERM_CACHE.get(key)
    if cached is not None:
        return cached
    parts = []
    for alias in _SKILL_ALIASES.get(key, (term.strip(),)):
        body = re.escape(alias)
        # "Go", "R", "C": as words these are English; only the exact casing counts.
        if len(alias) <= 2 and any(ch.isupper() for ch in alias):
            body = f"(?-i:{body})"
        parts.append(rf"(?<![\w+#.]){body}(?![\w+#])")
    pattern = re.compile("|".join(parts), re.IGNORECASE)
    _TERM_CACHE[key] = pattern
    return pattern


def _mentions(text: Optional[str], term: Optional[str]) -> bool:
    if not text or not term or not term.strip():
        return False
    return bool(_term_pattern(term).search(text))


# =============================================================================
# Small helpers
# =============================================================================


def _dedupe(values: Sequence[str]) -> List[str]:
    out: List[str] = []
    seen: Set[str] = set()
    for value in values:
        if value and value.strip() and value.strip().lower() not in seen:
            seen.add(value.strip().lower())
            out.append(value.strip())
    return out


def _ascii(value: str) -> str:
    return unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode("ascii")


def _thread_label(thread: Dict[str, Any]) -> str:
    title = thread.get("title") or THREAD_TITLE_PREFIX
    if "(" in title:
        return title
    stamp = _parse_iso(thread.get("created_at"))
    return f"{THREAD_TITLE_PREFIX} ({stamp:%B %Y})" if stamp else title


def _iso(value: datetime) -> str:
    return value.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _parse_iso(value: Optional[str]) -> Optional[datetime]:
    if not value or not isinstance(value, str):
        return None
    try:
        stamp = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    return stamp if stamp.tzinfo else stamp.replace(tzinfo=timezone.utc)
