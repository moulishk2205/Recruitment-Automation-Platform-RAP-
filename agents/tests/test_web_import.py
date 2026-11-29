"""
Recruiter URL import (``POST /v1/import-urls``, source ``WEB``) tests.

No network. The importer runs with an injected page fetcher and a scripted
resume parser; the real Crawlee fetcher is exercised against a throwaway
loopback server only; GitHub profiles go through ``httpx.MockTransport``.
MarkItDown conversion is real (the PDF and DOCX are built in the test).
"""

from __future__ import annotations

import asyncio
import hashlib
import io
import threading
import time
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Dict, List, Optional, Sequence

import httpx
import pytest

from api.routes.candidate_import import get_url_import_service
from core.errors import LlmNotConfiguredError
from core.search_strategy import SearchStrategy
from orchestrator.recruitment_orchestrator import RecruitmentOrchestrator
from providers.github_source import GitHubSource, profile_login
from providers.web_page_source import (
    BLOCKED_DOMAIN,
    BLOCKED_DOMAINS,
    FETCH_FAILED,
    NOT_A_CANDIDATE,
    PARSE_FAILED,
    ROBOTS_DISALLOWED,
    UNSUPPORTED_TYPE,
    CrawleePageFetcher,
    FetchedPage,
    SkippedUrl,
    WebPageSource,
    blocked_domain,
    normalize_url,
    validate_import_url,
    web_candidate_id,
)
from services.url_import_service import UrlImportService
from shared.schemas import ResumeSchema

UA = "RAP-Sourcing/1.0 (+test)"

# Fictional people on IANA-reserved domains.
JANE_URL = "https://jane.example.com/resume"
JANE_HTML = (
    "<html><head><title>Jane Example</title></head><body>"
    "<h1>Jane Example</h1><p>Senior Python Developer, Chennai</p>"
    "<p>jane@example.com</p><h2>Experience</h2><p>6 years building Java and "
    "Spring Boot microservices.</p><h2>Skills</h2><p>Java, Spring Boot, "
    "Microservices, AWS</p><a href='https://github.com/jane-example'>GitHub</a>"
    "</body></html>"
)
ARUN_URL = "https://arun.example.org/cv.pdf"
ABOUT_URL = "https://company.example.net/about"
ABOUT_HTML = (
    "<html><body><h1>About Example Corp</h1><p>We sell widgets.</p>"
    "<p>Contact: sales@example.net, +1 555 010 0199</p></body></html>"
)

PARSED: Dict[str, ResumeSchema] = {
    "jane@example.com": ResumeSchema(
        full_name="Jane Example",
        email="jane@example.com",
        location="Chennai",
        total_experience=6,
        current_designation="Senior Python Developer",
        skills=["Java", "Spring Boot", "Microservices", "AWS"],
        github="https://github.com/jane-example",
    ),
    "arun@example.org": ResumeSchema(
        full_name="Arun Example",
        email="arun@example.org",
        location="Chennai",
        total_experience=4,
        skills=["Java", "Spring Boot"],
    ),
}


class ScriptedParser:
    """Stand-in for the Gemini resume path: looks the result up by email."""

    def __init__(self) -> None:
        self.calls: List[str] = []

    def __call__(self, text: str) -> ResumeSchema:
        self.calls.append(text)
        for email, parsed in PARSED.items():
            if email in text:
                return parsed.model_copy(deep=True)
        # A page with no résumé: the parser finds nothing, honestly.
        return ResumeSchema()


def unavailable_parser(text: str) -> ResumeSchema:
    raise LlmNotConfiguredError()


class FakeFetcher:
    """Serves prepared results per URL and records what it was asked for."""

    def __init__(self, results: Dict[str, object]) -> None:
        self.results = results
        self.calls: List[List[str]] = []

    async def fetch(self, urls: Sequence[str], timeout_seconds: float):
        self.calls.append(list(urls))
        out = {}
        for url in urls:
            item = self.results.get(url)
            if item is None:
                out[url] = SkippedUrl(url, FETCH_FAILED, "The site answered HTTP 404.")
            else:
                out[url] = item
        return out


def page(url: str, body: bytes, content_type: str = "text/html; charset=utf-8", final_url=None):
    return FetchedPage(
        url=url,
        final_url=final_url or url,
        status=200,
        content_type=content_type,
        body=body,
        fetched_at="2026-10-14T09:00:00.000Z",
    )


def make_pdf(lines: Sequence[str]) -> bytes:
    """A one-page PDF with real text, built by hand (no network, no fixtures)."""
    ops = "BT /F1 12 Tf 72 720 Td 14 TL " + " ".join(f"({line}) Tj T*" for line in lines) + " ET"
    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R "
        "/Resources << /Font << /F1 5 0 R >> >> >>",
        f"<< /Length {len(ops)} >>\nstream\n{ops}\nendstream",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out = io.BytesIO()
    out.write(b"%PDF-1.4\n")
    offsets = []
    for number, body in enumerate(objects, 1):
        offsets.append(out.tell())
        out.write(f"{number} 0 obj\n{body}\nendobj\n".encode())
    xref = out.tell()
    out.write(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode())
    for offset in offsets:
        out.write(f"{offset:010d} 00000 n \n".encode())
    out.write(f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode())
    return out.getvalue()


def make_docx(paragraphs: Sequence[str]) -> bytes:
    body = "".join(f"<w:p><w:r><w:t>{p}</w:t></w:r></w:p>" for p in paragraphs)
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
        )
        archive.writestr(
            "_rels/.rels",
            '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
        )
        archive.writestr(
            "word/document.xml",
            '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            f"<w:body>{body}</w:body></w:document>",
        )
    return buffer.getvalue()


ARUN_PDF = make_pdf(
    ["Arun Example", "arun@example.org", "Experience: Java developer", "Skills: Java, Spring Boot"]
)


def default_pages() -> Dict[str, object]:
    return {
        JANE_URL: page(JANE_URL, JANE_HTML.encode()),
        ARUN_URL: page(ARUN_URL, ARUN_PDF, "application/pdf"),
        ABOUT_URL: page(ABOUT_URL, ABOUT_HTML.encode()),
    }


def make_source(tmp_path, fetcher=None, parser=None, **kw) -> WebPageSource:
    return WebPageSource(
        fetcher=fetcher if fetcher is not None else FakeFetcher(default_pages()),
        parser=parser if parser is not None else ScriptedParser(),
        cache_dir=tmp_path / "cache",
        **kw,
    )


def strategy() -> SearchStrategy:
    return SearchStrategy(
        job_titles=["Java Developer"], mandatory_skills=["Java"], locations=["Chennai"]
    )


REQUIREMENT = {
    "title": "Java Developer",
    "location": "Chennai",
    "minExperienceYears": 3,
    "skills": ["Java", "Spring Boot", "Microservices"],
    "description": "Java developer with Spring Boot.",
}


@pytest.fixture()
def use_source(client):
    """Point the route at an importer built from the given source."""

    def install(source: WebPageSource) -> None:
        client.app.dependency_overrides[get_url_import_service] = lambda: UrlImportService(
            source=source
        )

    yield install
    client.app.dependency_overrides.clear()


def post(client, urls, requirement=REQUIREMENT):
    body = {"requirementId": "RQ-1", "urls": urls}
    if requirement is not None:
        body["requirement"] = requirement
    return client.post("/v1/import-urls", json=body)


def by_code(body) -> Dict[str, List[str]]:
    out: Dict[str, List[str]] = {}
    for entry in body["skipped"]:
        out.setdefault(entry["code"], []).append(entry["url"])
    return out


# =============================================================================
# Blocked domains and URL identity (pure functions)
# =============================================================================


class TestBlockedDomains:
    @pytest.mark.parametrize("domain", BLOCKED_DOMAINS)
    def test_every_listed_domain_and_its_subdomains(self, domain):
        assert blocked_domain(f"https://{domain}/in/someone") == domain
        assert blocked_domain(f"https://www.{domain}/x") == domain
        assert blocked_domain(f"http://jobs.uk.{domain}/x?y=1") == domain
        assert blocked_domain(f"https://{domain.upper()}./x") == domain

    @pytest.mark.parametrize(
        "url, domain",
        [
            ("https://uk.indeed.co.uk/viewjob?jk=1", "indeed.com"),
            ("https://www.monster.ca/profile", "monster.com"),
            ("https://www.glassdoor.com.au/x", "glassdoor.com"),
            ("https://lnkd.in/abc123", "linkedin.com"),
            ("linkedin.com", "linkedin.com"),
        ],
    )
    def test_country_domains_and_the_linkedin_shortener(self, url, domain):
        assert blocked_domain(url) == domain

    @pytest.mark.parametrize(
        "url",
        [
            "https://notlinkedin.com/in/x",
            "https://linkedin.com.example.org/in/x",
            "https://dice.example.com/cv",
            "https://example.com/linkedin.com/in/x",
            "https://jane.example.com/?ref=indeed.com",
            "https://github.com/jane-example",
        ],
    )
    def test_lookalikes_are_not_blocked(self, url):
        assert blocked_domain(url) is None


class TestUrlIdentity:
    def test_same_page_same_id(self):
        base = web_candidate_id("https://jane.example.com/resume")
        for variant in (
            "http://jane.example.com/resume",
            "https://www.jane.example.com/resume/",
            "https://JANE.example.com:443/resume#top",
            "https://jane.example.com/resume?utm_source=x&fbclid=y",
        ):
            assert web_candidate_id(variant) == base, variant

    def test_identifying_query_and_path_case_are_kept(self):
        assert web_candidate_id("https://x.example.com/p?user=jane") != web_candidate_id(
            "https://x.example.com/p?user=bob"
        )
        assert web_candidate_id("https://x.example.com/Jane") != web_candidate_id(
            "https://x.example.com/jane"
        )

    def test_id_is_sha256_of_the_normalised_url(self):
        url = "https://jane.example.com/resume"
        assert web_candidate_id(url) == hashlib.sha256(
            normalize_url(url).encode()
        ).hexdigest()[:16]

    @pytest.mark.parametrize(
        "url, problem",
        [
            ("ftp://example.com/cv.pdf", "only http and https"),
            ("https://user:pass@example.com/cv", "credentials"),
            ("https:///nohost", "no host"),
            ("", "empty"),
        ],
    )
    def test_unusable_urls(self, url, problem):
        assert problem in (validate_import_url(url) or "")

    def test_github_profile_detection(self):
        assert profile_login("https://github.com/jane-example") == "jane-example"
        assert profile_login("https://www.github.com/jane-example/") == "jane-example"
        assert profile_login("https://github.com/jane-example/some-repo") is None
        assert profile_login("https://github.com/features") is None
        assert profile_login("https://gist.github.com/jane-example") is None


# =============================================================================
# HTTP: happy path, provenance, scoring
# =============================================================================


class TestImportUrlsEndpoint:
    def test_imports_pages_and_scores_them_like_sourced_candidates(self, client, use_source, tmp_path):
        fetcher = FakeFetcher(default_pages())
        use_source(make_source(tmp_path, fetcher=fetcher))

        response = post(client, [JANE_URL, ARUN_URL])

        assert response.status_code == 200, response.text
        body = response.json()
        assert body["requirementId"] == "RQ-1"
        assert body["skipped"] == []
        assert body["meta"]["model"]  # the configured model: the LLM path read the pages

        ranked = {c["email"]: c for c in body["rankedCandidates"]}
        assert set(ranked) == {"jane@example.com", "arun@example.org"}
        assert [c["rank"] for c in body["rankedCandidates"]] == [1, 2]

        jane = ranked["jane@example.com"]
        assert jane["fullName"] == "Jane Example"
        assert jane["source"] == "WEB"
        assert jane["sourceCandidateId"] == web_candidate_id(JANE_URL)
        assert jane["sourceUrl"] == JANE_URL
        assert jane["sourcedAt"] == "2026-10-14T09:00:00.000Z"
        assert jane["handle"] is None
        assert jane["github"] == "https://github.com/jane-example"
        assert jane["linkedin"] is None
        for key in ("matchScore", "finalScore", "locationScore", "locationNote", "complianceScore"):
            assert key in jane
        assert isinstance(jane["matchScore"], (int, float))
        assert "java" in jane["matchedSkills"]

        assert jane["provenance"] == [
            {
                "source": "WEB",
                "sourceCandidateId": web_candidate_id(JANE_URL),
                "sourceUrl": JANE_URL,
                "retrievedAt": "2026-10-14T09:00:00.000Z",
                "method": "PUBLIC_PAGE",
                "evidence": "Imported by a recruiter from jane.example.com",
            }
        ]
        # The PDF went through MarkItDown for real.
        assert ranked["arun@example.org"]["provenance"][0]["evidence"] == (
            "Imported by a recruiter from arun.example.org"
        )
        assert fetcher.calls == [[JANE_URL, ARUN_URL]]

    def test_entries_have_exactly_the_sourcing_job_shape(self, client, use_source, tmp_path):
        from agents.sourcing_agent.agent import SourcingAgent
        from api.contracts import RequirementContext
        from api.routes.extensions import _serialise_orchestration
        from core.mapping import requirement_context_to_schema
        from providers.base import CandidateSource, SourcedCandidate
        from providers.router import ProviderRouter

        class OneProfile(CandidateSource):
            NAME = "GITHUB"
            REQUIRES_CREDENTIALS = False

            @property
            def configured(self) -> bool:
                return True

            async def search(self, strategy):
                return [
                    SourcedCandidate(
                        source="GITHUB",
                        source_candidate_id="someone-example",
                        profile_url="https://github.com/someone-example",
                        source_metadata={"method": "OFFICIAL_API", "evidence": "test"},
                        full_name="Someone Example",
                        skills=["Java"],
                    )
                ]

        use_source(make_source(tmp_path))
        imported = post(client, [JANE_URL]).json()["rankedCandidates"][0]

        sourcing_run = asyncio.run(
            RecruitmentOrchestrator(
                sourcing_agent=SourcingAgent(router=ProviderRouter([OneProfile()]))
            ).run(requirement_context_to_schema(RequirementContext(**REQUIREMENT)))
        )
        reference = _serialise_orchestration(sourcing_run)["rankedCandidates"][0]

        assert set(imported) == set(reference)
        assert set(imported["provenance"][0]) == set(reference["provenance"][0])

    def test_every_url_is_accounted_for(self, client, use_source, tmp_path):
        use_source(make_source(tmp_path))
        urls = [JANE_URL, "https://www.linkedin.com/in/jane", ABOUT_URL, "https://gone.example.com/x"]

        body = post(client, urls).json()

        imported = {p["sourceUrl"] for c in body["rankedCandidates"] for p in c["provenance"]}
        skipped = {s["url"] for s in body["skipped"]}
        assert imported | skipped == set(urls)
        assert not imported & skipped
        # Skips come back in the order submitted.
        assert [s["url"] for s in body["skipped"]] == urls[1:]

    def test_duplicate_urls_are_read_once(self, client, use_source, tmp_path):
        fetcher = FakeFetcher(default_pages())
        use_source(make_source(tmp_path, fetcher=fetcher))

        body = post(client, [JANE_URL, JANE_URL + "/?utm_source=mail"]).json()

        assert fetcher.calls == [[JANE_URL]]
        assert len(body["rankedCandidates"]) == 1

    def test_two_pages_of_one_person_merge_with_both_provenances(self, client, use_source, tmp_path):
        second = "https://jane-example.example.org/about"
        pages = default_pages()
        pages[second] = page(second, JANE_HTML.encode())
        use_source(make_source(tmp_path, fetcher=FakeFetcher(pages)))

        body = post(client, [JANE_URL, second]).json()

        assert body["skipped"] == []
        assert len(body["rankedCandidates"]) == 1
        sources = [p["sourceUrl"] for p in body["rankedCandidates"][0]["provenance"]]
        assert sources == [JANE_URL, second]

    def test_fallback_parse_never_invents_a_name(self, client, use_source, tmp_path):
        use_source(make_source(tmp_path, parser=unavailable_parser))

        body = post(client, [JANE_URL]).json()

        # With no name and no skills, a fallback read is not saved as a
        # candidate: the recruiter is told to retry once Gemini recovers.
        assert body["rankedCandidates"] == []
        assert body["skipped"][0]["code"] == PARSE_FAILED
        assert "Try again" in body["skipped"][0]["reason"]

    def test_parse_is_cached_by_text(self, tmp_path):
        parser = ScriptedParser()
        source = make_source(tmp_path, parser=parser)
        asyncio.run(source.read([JANE_URL], strategy()))
        asyncio.run(source.read([JANE_URL], strategy()))
        assert len(parser.calls) == 1

    def test_slow_llm_falls_back_inside_the_budget(self, tmp_path):
        def slow_parser(text: str) -> ResumeSchema:
            time.sleep(3)
            return PARSED["jane@example.com"]

        source = make_source(tmp_path, parser=slow_parser, budget_seconds=1.0)

        async def timed():
            started = time.monotonic()
            result = await source.read([JANE_URL], strategy())
            return result, time.monotonic() - started

        # (asyncio.run then waits for the abandoned parser thread on shutdown;
        # a live server's loop does not.)
        result, elapsed = asyncio.run(timed())

        assert elapsed < 2.5
        assert result.used_llm is False
        # The timed-out page is reported for a retry, not saved half-read.
        assert result.candidates == []
        assert result.skipped[0].code == PARSE_FAILED

    def test_default_parser_uses_a_tight_llm_budget(self, monkeypatch, resume_llm_json):
        """The import's Gemini call fits the backend's timeout: 10s, one attempt per model."""
        from tests.conftest import make_resume_service

        service = make_resume_service(resume_llm_json)
        monkeypatch.setattr(
            "services.resume_service.ResumeParsingService", lambda: service
        )

        parsed = WebPageSource().parser(JANE_HTML)

        llm = service._service.agent.llm
        assert (llm.last_timeout, llm.last_max_retries) == (10, 1)
        assert parsed.full_name == "Strong Candidate"

    def test_requirement_context_is_required(self, client, use_source, tmp_path):
        use_source(make_source(tmp_path))
        response = post(client, [JANE_URL], requirement=None)
        assert response.status_code == 422
        assert response.json()["code"] == "CONTEXT_REQUIRED"

    @pytest.mark.parametrize(
        "urls",
        [
            [],
            [f"https://p{i}.example.com/cv" for i in range(6)],
            ["ftp://example.com/cv.pdf"],
            ["https://user:secret@example.com/cv"],
        ],
    )
    def test_invalid_url_lists_are_rejected(self, client, use_source, tmp_path, urls):
        use_source(make_source(tmp_path))
        response = post(client, urls)
        assert response.status_code == 422
        assert response.json()["code"] == "VALIDATION_FAILED"

    def test_requires_the_bearer_token(self, authed_client):
        response = authed_client.post(
            "/v1/import-urls",
            json={"requirementId": "RQ-1", "requirement": REQUIREMENT, "urls": [JANE_URL]},
        )
        assert response.status_code == 401


# =============================================================================
# Every skip code
# =============================================================================


class TestSkipCodes:
    def test_blocked_domains_are_never_fetched(self, client, use_source, tmp_path):
        fetcher = FakeFetcher(default_pages())
        use_source(make_source(tmp_path, fetcher=fetcher))
        urls = [
            "https://www.linkedin.com/in/jane",
            "https://www.monster.com/profile/1",
            "https://www.dice.com/jobs/1",
            "https://employers.indeed.com/x",
            "https://www.glassdoor.com/x",
            # Five URLs per request; the rest are covered by TestBlockedDomains.
        ]

        body = post(client, urls).json()

        assert by_code(body) == {BLOCKED_DOMAIN: urls}
        assert fetcher.calls == []  # not even handed to the fetcher
        reason = body["skipped"][0]["reason"]
        assert "linkedin.com" in reason and "Upload resumes" in reason
        assert "own browser" in reason

    def test_fetch_failure_is_reported(self, client, use_source, tmp_path):
        use_source(make_source(tmp_path))
        body = post(client, ["https://gone.example.com/x"]).json()
        assert body["skipped"] == [
            {"url": "https://gone.example.com/x", "code": FETCH_FAILED, "reason": "The site answered HTTP 404."}
        ]
        assert body["rankedCandidates"] == []

    def test_unsupported_type(self, client, use_source, tmp_path):
        url = "https://jane.example.com/photo.png"
        pages = {url: page(url, b"\x89PNG\r\n\x1a\n....", "image/png")}
        use_source(make_source(tmp_path, fetcher=FakeFetcher(pages)))

        skipped = post(client, [url]).json()["skipped"]

        assert skipped[0]["code"] == UNSUPPORTED_TYPE
        assert "image/png" in skipped[0]["reason"]

    def test_generic_type_is_sniffed_from_the_extension_and_bytes(self, client, use_source, tmp_path):
        docx_url = "https://arun.example.org/download?id=7"
        pages = {
            docx_url: page(
                docx_url,
                make_docx(["Arun Example", "arun@example.org", "Skills: Java"]),
                "application/octet-stream",
            )
        }
        use_source(make_source(tmp_path, fetcher=FakeFetcher(pages)))

        body = post(client, [docx_url]).json()

        assert body["skipped"] == []
        assert body["rankedCandidates"][0]["email"] == "arun@example.org"

    def test_not_a_candidate_when_the_llm_finds_no_person(self, client, use_source, tmp_path):
        use_source(make_source(tmp_path))
        skipped = post(client, [ABOUT_URL]).json()["skipped"]
        assert skipped[0]["code"] == NOT_A_CANDIDATE

    def test_contact_page_read_by_the_fallback_is_retryable(self, client, use_source, tmp_path):
        # The fallback finds an email and a phone but cannot judge whether the
        # page is a résumé, so the recruiter is asked to retry, not told "no".
        use_source(make_source(tmp_path, parser=unavailable_parser))
        skipped = post(client, [ABOUT_URL]).json()["skipped"]
        assert skipped[0]["code"] == PARSE_FAILED

    def test_parse_failed_when_no_text_can_be_extracted(self, client, use_source, tmp_path):
        url = "https://scan.example.com/cv.pdf"
        pages = {url: page(url, make_pdf([]), "application/pdf")}
        use_source(make_source(tmp_path, fetcher=FakeFetcher(pages)))

        skipped = post(client, [url]).json()["skipped"]

        assert skipped[0]["code"] == PARSE_FAILED
        assert "OCR" in skipped[0]["reason"]

    def test_parse_failed_when_conversion_raises(self, client, use_source, tmp_path):
        def broken(body, extension, charset):
            raise ValueError("corrupt")

        source = WebPageSource(
            fetcher=FakeFetcher(default_pages()),
            parser=ScriptedParser(),
            converter=broken,
            cache_dir=tmp_path / "cache",
        )
        use_source(source)

        skipped = post(client, [JANE_URL]).json()["skipped"]

        assert skipped[0]["code"] == PARSE_FAILED
        assert "ValueError" in skipped[0]["reason"]
        assert "corrupt" not in skipped[0]["reason"]  # type only, never the raw message

    def test_robots_disallow_code_passes_through(self, client, use_source, tmp_path):
        url = "https://private.example.com/cv"
        reason = "The site's robots.txt does not allow automated access to this page."
        pages = {url: SkippedUrl(url, ROBOTS_DISALLOWED, reason)}
        use_source(make_source(tmp_path, fetcher=FakeFetcher(pages)))

        assert by_code(post(client, [url]).json()) == {ROBOTS_DISALLOWED: [url]}


# =============================================================================
# GitHub profiles: official API, not the page
# =============================================================================


def github_client(user: Optional[dict], repos=None, status: int = 200, headers=None, calls=None):
    def handler(request: httpx.Request) -> httpx.Response:
        if calls is not None:
            calls.append((request.url.path, request.headers.get("user-agent")))
        if request.url.path.endswith("/repos"):
            return httpx.Response(200, json=repos or [])
        if user is None:
            return httpx.Response(status, json={"message": "x"}, headers=headers or {})
        return httpx.Response(200, json=user)

    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


GITHUB_USER = {
    "login": "jane-example",
    "type": "User",
    "html_url": "https://github.com/jane-example",
    "name": "Jane Example",
    "company": "@ExampleCorp",
    "location": "Chennai",
    "bio": "Java and Spring Boot engineer",
    "blog": "jane.example.com",
    "email": None,
}


class TestGitHubProfiles:
    def test_profile_url_uses_the_api_and_keeps_web_provenance(self, client, use_source, tmp_path):
        calls: List[tuple] = []
        github = GitHubSource(
            client=github_client(
                GITHUB_USER,
                repos=[
                    {"language": "Java", "fork": False},
                    {"language": "Java", "fork": False},
                    {"language": "Go", "fork": False},
                    {"language": "Rust", "fork": True},
                ],
                calls=calls,
            ),
            user_agent=UA,
            request_delay=0,
        )
        fetcher = FakeFetcher({})
        use_source(make_source(tmp_path, fetcher=fetcher, github=github))
        url = "https://github.com/jane-example"

        body = post(client, [url]).json()

        assert fetcher.calls == []  # no page fetch for a GitHub profile
        assert [path for path, _ in calls] == ["/users/jane-example", "/users/jane-example/repos"]
        assert {ua for _, ua in calls} == {UA}
        jane = body["rankedCandidates"][0]
        assert jane["fullName"] == "Jane Example"
        assert jane["handle"] == "jane-example"
        assert jane["source"] == "WEB"
        assert jane["sourceCandidateId"] == web_candidate_id(url)
        assert jane["sourceUrl"] == url
        assert jane["skills"][:2] == ["java", "go"]  # own repos only; the fork is not theirs
        provenance = jane["provenance"][0]
        assert provenance["method"] == "OFFICIAL_API"
        assert provenance["evidence"].startswith("Imported by a recruiter from github.com")

    def test_missing_profile(self, client, use_source, tmp_path):
        github = GitHubSource(client=github_client(None, status=404), request_delay=0)
        use_source(make_source(tmp_path, github=github))
        skipped = post(client, ["https://github.com/nobody-example"]).json()["skipped"]
        assert skipped[0]["code"] == FETCH_FAILED

    def test_rate_limit_is_reported_not_retried(self, client, use_source, tmp_path):
        calls: List[tuple] = []
        github = GitHubSource(
            client=github_client(
                None, status=403, headers={"X-RateLimit-Remaining": "0"}, calls=calls
            ),
            request_delay=0,
        )
        use_source(make_source(tmp_path, github=github))

        skipped = post(client, ["https://github.com/jane-example"]).json()["skipped"]

        assert skipped[0]["code"] == FETCH_FAILED
        assert "rate limit" in skipped[0]["reason"]
        assert len(calls) == 1

    def test_empty_profile_is_not_a_candidate(self, client, use_source, tmp_path):
        empty = {"login": "quiet-example", "type": "User", "html_url": "https://github.com/quiet-example"}
        github = GitHubSource(client=github_client(empty, repos=[]), request_delay=0)
        use_source(make_source(tmp_path, github=github))
        skipped = post(client, ["https://github.com/quiet-example"]).json()["skipped"]
        assert skipped[0]["code"] == NOT_A_CANDIDATE


# =============================================================================
# The real Crawlee fetcher — loopback only
# =============================================================================


class _Site(BaseHTTPRequestHandler):
    robots = b"User-agent: *\nDisallow: /private\n"
    log: List[tuple] = []

    def log_message(self, *args):  # noqa: D401 — silence the default stderr log
        pass

    def do_GET(self):  # noqa: N802
        type(self).log.append((self.path, self.headers.get("User-Agent")))
        routes = {
            "/robots.txt": (200, "text/plain", self.robots),
            "/cv": (200, "text/html; charset=utf-8", JANE_HTML.encode()),
            "/private/cv": (200, "text/html", b"<html>never served</html>"),
            "/cv.pdf": (200, "application/pdf", ARUN_PDF),
            "/big": (200, "text/html", b"x" * 4096),
        }
        redirects = {
            "/to-linkedin": "https://www.linkedin.com/in/jane",
            "/moved": "/cv.pdf",
            "/loop": "/loop",
        }
        if self.path in redirects:
            self.send_response(302)
            self.send_header("Location", redirects[self.path])
            self.end_headers()
            return
        if self.path not in routes:
            self.send_response(404)
            self.end_headers()
            return
        status, content_type, body = routes[self.path]
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


@pytest.fixture()
def site():
    _Site.log = []
    server = ThreadingHTTPServer(("127.0.0.1", 0), _Site)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}"
    finally:
        server.shutdown()
        server.server_close()


def loopback_fetcher(**kw) -> CrawleePageFetcher:
    options = dict(
        max_requests_per_minute=600,
        url_timeout_seconds=5,
        allow_private_networks=True,  # the fixture site is on 127.0.0.1
    )
    options.update(kw)
    return CrawleePageFetcher(UA, **options)


class TestCrawleePageFetcher:
    @pytest.mark.asyncio
    async def test_polite_fetch_and_every_failure_mode(self, site):
        urls = [
            f"{site}/cv",
            f"{site}/private/cv",
            f"{site}/missing",
            f"{site}/to-linkedin",
            f"{site}/moved",
            f"{site}/loop",
        ]

        results = await loopback_fetcher().fetch(urls, timeout_seconds=30)

        cv = results[f"{site}/cv"]
        assert isinstance(cv, FetchedPage) and cv.body == JANE_HTML.encode()
        assert results[f"{site}/private/cv"].code == ROBOTS_DISALLOWED
        assert results[f"{site}/missing"] == SkippedUrl(
            f"{site}/missing", FETCH_FAILED, "The site answered HTTP 404."
        )
        assert results[f"{site}/to-linkedin"].code == BLOCKED_DOMAIN
        moved = results[f"{site}/moved"]
        assert isinstance(moved, FetchedPage)
        assert moved.url == f"{site}/moved" and moved.final_url == f"{site}/cv.pdf"
        assert moved.content_type == "application/pdf"
        assert results[f"{site}/loop"].code == FETCH_FAILED

        paths = [path for path, _ in _Site.log]
        assert "/private/cv" not in paths  # robots.txt said no: never requested
        assert paths.count("/robots.txt") == 1
        # Honest User-Agent on every request, robots.txt included.
        assert {ua for _, ua in _Site.log} == {UA}

    @pytest.mark.asyncio
    async def test_oversized_body_is_refused(self, site):
        results = await loopback_fetcher(max_bytes=1024).fetch([f"{site}/big"], timeout_seconds=30)
        assert results[f"{site}/big"].code == FETCH_FAILED
        assert "larger than" in results[f"{site}/big"].reason

    @pytest.mark.asyncio
    async def test_private_addresses_are_refused_without_a_request(self, site):
        fetcher = loopback_fetcher(allow_private_networks=False)
        port = site.rsplit(":", 1)[1]

        results = await fetcher.fetch(
            [f"{site}/cv", f"http://localhost:{port}/cv"], timeout_seconds=30
        )

        for result in results.values():
            assert result.code == FETCH_FAILED
            assert "private or internal network" in result.reason
        assert _Site.log == []

    @pytest.mark.asyncio
    async def test_whole_import_through_the_real_fetcher(self, site, tmp_path):
        source = WebPageSource(
            fetcher=loopback_fetcher(),
            parser=ScriptedParser(),
            cache_dir=tmp_path / "cache",
        )

        result = await source.read([f"{site}/cv", f"{site}/moved", f"{site}/private/cv"], strategy())

        assert {c.email for c in result.candidates} == {"jane@example.com", "arun@example.org"}
        assert [s.code for s in result.skipped] == [ROBOTS_DISALLOWED]
        arun = next(c for c in result.candidates if c.email == "arun@example.org")
        assert arun.profile_url == f"{site}/moved"
        assert arun.source_metadata["final_url"] == f"{site}/cv.pdf"
        assert arun.source_metadata["method"] == "PUBLIC_PAGE"
