"""
Hacker News "Who wants to be hired?" source tests.

No network. Thread discovery runs the real ``search()`` against
``httpx.MockTransport`` serving a recorded-shape Algolia payload; thread pages
come from fixture HTML through the injectable page fetcher. The Crawlee fetcher
itself is exercised against a throwaway loopback server, never the internet.
"""

from __future__ import annotations

import json
import threading
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Dict, List, Sequence

import httpx
import pytest

from core.search_strategy import SearchStrategy
from shared.config import Settings
from providers.hacker_news_source import (
    CrawleeThreadFetcher,
    HackerNewsSource,
    deobfuscate_email,
    extract_post_fields,
    is_us_location,
    next_page_url,
    parse_thread_page,
)

FIXTURES = Path(__file__).parent / "fixtures"
PAGE_1 = (FIXTURES / "hn_thread_page1.html").read_text(encoding="utf-8")
PAGE_2 = (FIXTURES / "hn_thread_page2.html").read_text(encoding="utf-8")
ALGOLIA = json.loads((FIXTURES / "hn_algolia_threads.json").read_text(encoding="utf-8"))

OCTOBER = "49922568"
NOW = datetime(2026, 10, 14, 12, 0, tzinfo=timezone.utc)


def strategy(**overrides) -> SearchStrategy:
    skills = ["Python", "FastAPI", "PostgreSQL", "AWS", "Docker"]
    base = dict(
        requirement_id="req-hn",
        job_titles=["Senior Python Developer"],
        mandatory_skills=skills,
        keywords=skills,
        locations=["Austin, TX"],
        min_experience_years=5,
        max_results_per_provider=10,
    )
    base.update(overrides)
    return SearchStrategy(**base)


class FakeFetcher:
    """Serves fixture pages and records what was asked for."""

    def __init__(self, pages: Dict[str, List[str]] = None) -> None:
        self.pages = pages if pages is not None else {OCTOBER: [PAGE_1, PAGE_2]}
        self.calls: List[List[str]] = []

    async def fetch(self, thread_ids: Sequence[str]) -> Dict[str, List[str]]:
        self.calls.append(list(thread_ids))
        return {tid: self.pages[tid] for tid in thread_ids if tid in self.pages}


class Clock:
    def __init__(self, now: datetime = NOW) -> None:
        self.now = now

    def __call__(self) -> datetime:
        return self.now


def algolia_client(capture: dict) -> httpx.AsyncClient:
    def handler(request: httpx.Request) -> httpx.Response:
        capture.setdefault("calls", 0)
        capture["calls"] += 1
        capture["url"] = str(request.url)
        capture["user_agent"] = request.headers.get("user-agent")
        return httpx.Response(200, json=ALGOLIA)

    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def source(tmp_path, fetcher=None, clock=None, threads=1, capture=None, **kw) -> HackerNewsSource:
    return HackerNewsSource(
        threads=threads,
        cache_dir=tmp_path / "hn",
        cache_ttl_hours=6,
        user_agent="RAP-Sourcing/1.0 (+test)",
        http_client=algolia_client(capture if capture is not None else {}),
        page_fetcher=fetcher or FakeFetcher(),
        clock=clock or Clock(),
        **kw,
    )


# =============================================================================
# Parsing
# =============================================================================


class TestParsing:
    def test_keeps_top_level_comments_only(self):
        posts = parse_thread_page(PAGE_1)
        ids = [p["comment_id"] for p in posts]

        # 49922605 is a reply (indent 40); 49922608 is deleted (no author).
        assert ids == ["49922601", "49922602", "49922603", "49922604", "49922606", "49922607"]
        assert posts[0]["author"] == "alice_dev"
        assert posts[0]["posted_at"] == "2026-10-01T15:20:00Z"

    def test_text_keeps_paragraphs_and_links_keep_full_href(self):
        alice = parse_thread_page(PAGE_1)[0]

        assert alice["text"].splitlines()[:3] == [
            "Location: Austin, TX",
            "Remote: Yes",
            "Willing to relocate: No",
        ]
        # HN shortens long link text; the href is the real URL.
        assert "https://alice.example.com/files/alice-resume-2026.pdf" in alice["links"]

    def test_follows_more_link(self):
        assert (
            next_page_url(PAGE_1, f"https://news.ycombinator.com/item?id={OCTOBER}")
            == f"https://news.ycombinator.com/item?id={OCTOBER}&p=2"
        )
        assert next_page_url(PAGE_2, "https://news.ycombinator.com/") is None


class TestExtraction:
    def _fields(self, comment_id: str, page: str = PAGE_1) -> dict:
        post = next(p for p in parse_thread_page(page) if p["comment_id"] == comment_id)
        return extract_post_fields(post["text"], post["links"])

    def test_labelled_fields_and_links(self):
        f = self._fields("49922601")

        assert f["location"] == "Austin, TX"
        assert f["remote"] == "Yes"
        assert f["relocate"] == "No"
        assert f["technologies"] == ["Python", "FastAPI", "PostgreSQL", "AWS", "Docker", "Terraform"]
        assert f["resume_url"] == "https://alice.example.com/files/alice-resume-2026.pdf"
        assert f["github"] == "https://github.com/alice-dev"
        assert f["linkedin"] == "https://www.linkedin.com/in/alice-dev-example"
        assert f["years"] == 8.0
        # No "Name:" line -> no name. The handle is not a name.
        assert f["name"] is None
        # The shortened résumé link text must not become a "portfolio".
        assert f["portfolio"] is None

    @pytest.mark.parametrize(
        "comment_id, email",
        [
            ("49922601", "alice.dev@example.com"),  # [at] / [dot]
            ("49922603", "carol@example.net"),  # (at) / (dot)
            ("49922606", "frank@example.com"),  # " at " / " dot "
        ],
    )
    def test_obfuscated_email(self, comment_id, email):
        assert self._fields(comment_id)["email"] == email

    def test_deobfuscate_forms(self):
        assert deobfuscate_email("jo [at] mail [dot] io") == "jo@mail.io"
        assert deobfuscate_email("jo(AT)mail(DOT)io") == "jo@mail.io"
        assert deobfuscate_email("jo at mail dot io") == "jo@mail.io"

    def test_name_only_when_explicitly_stated(self):
        assert self._fields("49922603")["name"] == "Carol Example"

    def test_fields_run_together_in_one_paragraph(self):
        f = self._fields("49922606")
        assert f["location"] == "New York, NY"
        assert f["relocate"] == "Yes"
        assert f["technologies"] == ["Go", "Postgres", "Kubernetes", "gRPC"]

    def test_mailto_and_website(self):
        f = self._fields("49922701", PAGE_2)
        assert f["email"] == "gina@example.dev"
        assert f["portfolio"] == "https://gina.example.dev"
        assert f["linkedin"] is None


class TestUsDetection:
    @pytest.mark.parametrize(
        "value, expected",
        [
            ("Austin, TX", True),
            ("Remote (USA only)", True),
            ("United States", True),
            ("Portland, Oregon", True),
            ("SF Bay Area", True),
            ("Indianapolis, IN", True),
            ("Berlin, Germany", False),
            ("Bangalore, IN", False),  # a country code, not Indiana
            ("Toronto, ON", False),
            ("Remote", False),
            ("sf", False),
            ("Tbilisi, Georgia", False),  # the country
            ("Atlanta, Georgia", True),
            (None, False),
        ],
    )
    def test_location_values(self, value, expected):
        assert is_us_location(value) is expected

    def test_abroad_with_us_timezone_overlap_is_not_us(self):
        from providers.hacker_news_source import _location_allowed

        text = "Location: Pune, India\nRemote: Yes, happy to overlap with US hours"
        fields = extract_post_fields(text)
        assert _location_allowed(fields, text, strategy()) is False

        text = "Location: Remote\nRemote: Yes (US citizen)"
        assert _location_allowed(extract_post_fields(text), text, strategy()) is True


# =============================================================================
# Search: filtering, ranking, provenance
# =============================================================================


class TestSearch:
    @pytest.mark.asyncio
    async def test_us_and_skill_filter_with_ranking(self, tmp_path):
        results = await source(tmp_path).search(strategy())
        handles = [c.source_metadata["handle"] for c in results]

        # bob (Berlin), heidi (Bangalore, IN): not US. dave: no requested skill.
        # eve: a reply. carol: remote with an explicit US mention.
        # Order is location first: alice is in Austin, frank will relocate,
        # then gina (3 skills) ahead of carol (2 skills).
        assert handles == ["alice_dev", "frank_go", "gina_data", "carol_ml"]

    @pytest.mark.asyncio
    async def test_provenance_metadata(self, tmp_path):
        alice = (await source(tmp_path).search(strategy()))[0]

        assert alice.source == "HACKER_NEWS"
        assert alice.source_candidate_id == "49922601"
        assert alice.profile_url == "https://news.ycombinator.com/item?id=49922601"
        assert alice.retrieved_at == "2026-10-14T12:00:00Z"
        assert alice.full_name is None
        assert alice.email == "alice.dev@example.com"
        assert alice.location == "Austin, TX"
        assert alice.total_experience == 8.0
        assert {"Python", "FastAPI", "PostgreSQL", "AWS", "Docker"} <= set(alice.skills)
        assert alice.resume_text.startswith("Location: Austin, TX")

        meta = alice.source_metadata
        assert meta["method"] == "PUBLIC_PAGE"
        assert meta["evidence"] == (
            "Ask HN: Who wants to be hired? (October 2026), comment by alice_dev"
        )
        assert meta["handle"] == "alice_dev"
        assert meta["thread_id"] == OCTOBER
        assert meta["posted_at"] == "2026-10-01T15:20:00Z"
        assert meta["resume_url"] == "https://alice.example.com/files/alice-resume-2026.pdf"
        assert meta["remote"] == "Yes"
        assert meta["relocate"] == "No"
        assert meta["github"] == "https://github.com/alice-dev"
        assert meta["linkedin"].startswith("https://www.linkedin.com/")
        assert meta["portfolio"] is None

    @pytest.mark.asyncio
    async def test_explicit_name_is_kept(self, tmp_path):
        results = await source(tmp_path).search(strategy())
        carol = next(c for c in results if c.source_metadata["handle"] == "carol_ml")
        assert carol.full_name == "Carol Example"
        assert carol.email == "carol@example.net"

    @pytest.mark.asyncio
    async def test_one_record_per_person_newest_post_wins(self, tmp_path):
        # The same people posting again in the September thread.
        september = PAGE_1.replace("4992260", "4952290").replace("2026-10-0", "2026-09-0")
        fetcher = FakeFetcher({OCTOBER: [PAGE_1, PAGE_2], "49522896": [september]})
        results = await source(tmp_path, fetcher=fetcher, threads=2).search(strategy())

        handles = [c.source_metadata["handle"] for c in results]
        assert handles == ["alice_dev", "frank_go", "gina_data", "carol_ml"]
        assert all(c.source_metadata["thread_id"] == OCTOBER for c in results)

    @pytest.mark.asyncio
    async def test_skill_filter_excludes_non_matching(self, tmp_path):
        results = await source(tmp_path).search(
            strategy(mandatory_skills=["Rust"], keywords=["Rust"])
        )
        assert results == []

    @pytest.mark.asyncio
    async def test_non_us_requirement_matches_requested_city(self, tmp_path):
        results = await source(tmp_path).search(strategy(locations=["Berlin, Germany"]))
        assert [c.source_metadata["handle"] for c in results] == ["bob_backend"]

    @pytest.mark.asyncio
    async def test_caps_at_max_results(self, tmp_path):
        results = await source(tmp_path).search(strategy(max_results_per_provider=2))
        assert [c.source_metadata["handle"] for c in results] == ["alice_dev", "frank_go"]

    @pytest.mark.asyncio
    async def test_unsearchable_strategy_makes_no_requests(self, tmp_path):
        capture: dict = {}
        fetcher = FakeFetcher()
        results = await source(tmp_path, fetcher=fetcher, capture=capture).search(
            SearchStrategy(locations=["Austin, TX"])
        )
        assert results == []
        assert capture.get("calls") is None
        assert fetcher.calls == []


class TestThreadsAndCache:
    @pytest.mark.asyncio
    async def test_discovers_latest_hired_threads_only(self, tmp_path):
        capture: dict = {}
        fetcher = FakeFetcher()
        await source(tmp_path, fetcher=fetcher, threads=3, capture=capture).search(strategy())

        # "Who is hiring?" job-ad threads are filtered out; newest first; K=3.
        assert fetcher.calls == [[OCTOBER, "49522896", "49156682"]]
        assert "author_whoishiring" in capture["url"]
        assert capture["user_agent"] == "RAP-Sourcing/1.0 (+test)"

    @pytest.mark.asyncio
    async def test_repeat_runs_use_cache_until_ttl(self, tmp_path):
        clock = Clock()
        capture: dict = {}
        fetcher = FakeFetcher()
        hn = source(tmp_path, fetcher=fetcher, clock=clock, capture=capture)

        first = await hn.search(strategy())
        assert (tmp_path / "hn" / f"{OCTOBER}.json").exists()

        clock.now = NOW + timedelta(hours=5)
        second = await hn.search(strategy())

        assert len(fetcher.calls) == 1  # no refetch inside the TTL
        assert capture["calls"] == 1  # thread list cached too
        assert [c.source_candidate_id for c in second] == [c.source_candidate_id for c in first]
        # retrieved_at is when the page was fetched, not when the cache was read.
        assert second[0].retrieved_at == "2026-10-14T12:00:00Z"

        clock.now = NOW + timedelta(hours=7)
        await hn.search(strategy())
        assert len(fetcher.calls) == 2
        assert capture["calls"] == 2

    @pytest.mark.asyncio
    async def test_unfetched_thread_is_not_cached(self, tmp_path):
        fetcher = FakeFetcher(pages={})
        hn = source(tmp_path, fetcher=fetcher)

        assert await hn.search(strategy()) == []
        assert not (tmp_path / "hn" / f"{OCTOBER}.json").exists()

        fetcher.pages = {OCTOBER: [PAGE_1]}
        assert await hn.search(strategy())  # retried, not hidden for TTL hours
        assert len(fetcher.calls) == 2

    def test_status_and_router_budget(self, tmp_path):
        hn = source(tmp_path, timeout_seconds=600)
        status = hn.status()

        assert hn.configured is True
        assert status.integration_state == "IMPLEMENTED"
        assert status.requires_credentials is False
        assert hn.timeout_seconds == 600

        from providers.router import ProviderRouter

        router = ProviderRouter([hn], timeout_seconds=25)
        assert router._timeout_for(hn) == 600


# =============================================================================
# Crawlee fetcher — loopback only
# =============================================================================


class _FixtureSite(BaseHTTPRequestHandler):
    """A stand-in for news.ycombinator.com on 127.0.0.1."""

    robots = b"User-Agent: *\nCrawl-delay: 1\nDisallow: /x?\n"
    log: List[tuple] = []

    def log_message(self, *args):  # noqa: D401 — silence the default stderr log
        pass

    def do_GET(self):  # noqa: N802
        type(self).log.append((self.path, self.headers.get("User-Agent")))
        if self.path == "/robots.txt":
            body = self.robots
        elif self.path == f"/item?id={OCTOBER}&p=2":
            body = PAGE_2.encode()
        elif self.path == f"/item?id={OCTOBER}":
            body = PAGE_1.encode()
        else:
            self.send_response(404)
            self.end_headers()
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.end_headers()
        self.wfile.write(body)


@pytest.fixture()
def fixture_site():
    _FixtureSite.log = []
    _FixtureSite.robots = b"User-Agent: *\nCrawl-delay: 1\nDisallow: /x?\n"
    server = ThreadingHTTPServer(("127.0.0.1", 0), _FixtureSite)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}/"
    finally:
        server.shutdown()
        server.server_close()


class TestCrawleeFetcher:
    @pytest.mark.asyncio
    async def test_polite_crawl_follows_more_and_refetches(self, fixture_site):
        fetcher = CrawleeThreadFetcher(
            user_agent="RAP-Sourcing/1.0 (+test)",
            max_requests_per_minute=120,
            base_url=fixture_site,
        )

        first = await fetcher.fetch([OCTOBER])
        second = await fetcher.fetch([OCTOBER])  # same process: must not be deduplicated away

        assert first[OCTOBER] == [PAGE_1, PAGE_2]
        assert second[OCTOBER] == [PAGE_1, PAGE_2]

        paths = [path for path, _ in _FixtureSite.log]
        assert paths.count("/robots.txt") == 2
        assert paths.count(f"/item?id={OCTOBER}") == 2
        # Honest User-Agent on every request, robots.txt included.
        assert {ua for _, ua in _FixtureSite.log} == {"RAP-Sourcing/1.0 (+test)"}

    @pytest.mark.asyncio
    async def test_robots_disallow_is_honoured(self, fixture_site):
        _FixtureSite.robots = b"User-Agent: *\nDisallow: /item\n"
        fetcher = CrawleeThreadFetcher(
            user_agent="RAP-Sourcing/1.0 (+test)",
            max_requests_per_minute=120,
            base_url=fixture_site,
        )

        assert await fetcher.fetch([OCTOBER]) == {}
        assert [path for path, _ in _FixtureSite.log] == ["/robots.txt"]
        assert fetcher.skipped


# =============================================================================
# Cache lifetime by thread age, and background refresh
# =============================================================================


class TestCacheLifetime:
    def _source(self, tmp_path, now):
        return HackerNewsSource(
            cache_dir=tmp_path, cache_ttl_hours=6, clock=lambda: now
        )

    def test_current_month_thread_uses_the_short_ttl(self, tmp_path):
        now = datetime(2026, 10, 21, tzinfo=timezone.utc)
        source = self._source(tmp_path, now)
        thread = {"id": "1", "created_at": "2026-10-01T15:00:00Z"}
        assert source._ttl_for(thread) == timedelta(hours=6)

    def test_past_month_threads_are_cached_for_a_week(self, tmp_path):
        now = datetime(2026, 10, 21, tzinfo=timezone.utc)
        source = self._source(tmp_path, now)
        thread = {"id": "2", "created_at": "2026-08-01T15:00:00Z"}
        assert source._ttl_for(thread) == timedelta(hours=Settings.HN_ARCHIVE_CACHE_TTL_HOURS)

    def test_unknown_thread_age_is_treated_as_current(self, tmp_path):
        now = datetime(2026, 10, 21, tzinfo=timezone.utc)
        assert self._source(tmp_path, now)._ttl_for({"id": "3"}) == timedelta(hours=6)
