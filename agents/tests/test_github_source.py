"""
GitHub candidate-source tests.

Runs the real ``search()`` against ``httpx.MockTransport`` — real query string,
headers, rate-limit handling and profile mapping; only the socket is substituted.
"""

from __future__ import annotations

from typing import List, Optional

import httpx
import pytest

from core.search_strategy import SearchStrategy
from providers.github_source import CONTACT_POLICY, GitHubRateLimitError, GitHubSource
from providers.router import ProviderRouter


def strategy(**overrides) -> SearchStrategy:
    skills = ["Python", "FastAPI", "PostgreSQL", "AWS", "Docker"]
    base = dict(
        requirement_id="req-gh",
        job_titles=["Senior Python Developer"],
        mandatory_skills=skills,
        keywords=skills,
        locations=["Austin, TX"],
        max_results_per_provider=10,
    )
    base.update(overrides)
    return SearchStrategy(**base)


SEARCH = {
    "total_count": 3,
    "incomplete_results": False,
    "items": [
        {"login": "octo-ada", "type": "User", "html_url": "https://github.com/octo-ada"},
        {"login": "octo-bo", "type": "User", "html_url": "https://github.com/octo-bo"},
        {"login": "octo-cy", "type": "User", "html_url": "https://github.com/octo-cy"},
    ],
}

USERS = {
    "octo-ada": {
        "login": "octo-ada",
        "html_url": "https://github.com/octo-ada",
        "name": "Ada Example",
        "company": "@acme",
        "blog": "ada.example.dev",
        "location": "Austin, TX",
        "email": "ada@example.dev",
        "hireable": True,
        "bio": "Backend engineer. FastAPI and PostgreSQL on AWS.",
        "public_repos": 42,
        "updated_at": "2026-09-30T10:00:00Z",
    },
    "octo-bo": {
        "login": "octo-bo",
        "html_url": "https://github.com/octo-bo",
        "name": None,
        "company": None,
        "blog": "https://www.linkedin.com/in/bo-example",
        "location": "Austin, Texas",
        "email": None,
        "hireable": None,
        "bio": None,
        "public_repos": 7,
        "updated_at": "2026-08-01T10:00:00Z",
    },
    "octo-cy": {
        "login": "octo-cy",
        "html_url": "https://github.com/octo-cy",
        "name": "Cy Example",
        "company": None,
        "blog": "",
        "location": "Austin",
        "email": None,
        "hireable": False,
        "bio": "Data engineer",
        "public_repos": 3,
        "updated_at": "2026-07-01T10:00:00Z",
    },
}


class FakeGitHub:
    """Routes /search/users and /users/<login>; can exhaust the rate limit."""

    def __init__(
        self,
        exhaust_after: Optional[int] = None,
        refuse_after: Optional[int] = None,
        search_status: int = 200,
    ) -> None:
        self.requests: List[httpx.Request] = []
        self.exhaust_after = exhaust_after  # profile N reports Remaining: 0
        self.refuse_after = refuse_after  # profile N+1 onwards gets 403
        self.search_status = search_status
        self.profiles_served = 0

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        path = request.url.path

        if path == "/search/users":
            if self.search_status != 200:
                return httpx.Response(
                    self.search_status,
                    headers={"X-RateLimit-Remaining": "0", "X-RateLimit-Reset": "1790000000"},
                    json={"message": "API rate limit exceeded"},
                )
            return httpx.Response(200, headers={"X-RateLimit-Remaining": "9"}, json=SEARCH)

        login = path.rsplit("/", 1)[-1]
        if self.refuse_after is not None and self.profiles_served >= self.refuse_after:
            return httpx.Response(
                403,
                headers={"X-RateLimit-Remaining": "0", "X-RateLimit-Reset": "1790000000"},
                json={"message": "API rate limit exceeded"},
            )
        self.profiles_served += 1
        remaining = "0" if self.exhaust_after == self.profiles_served else "50"
        return httpx.Response(200, headers={"X-RateLimit-Remaining": remaining}, json=USERS[login])

    def client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(transport=httpx.MockTransport(self.handler))


def github(fake: FakeGitHub, http: httpx.AsyncClient, **kw) -> GitHubSource:
    kw.setdefault("token", "")
    return GitHubSource(
        client=http,
        user_agent="RAP-Sourcing/1.0 (+test)",
        request_delay=0,
        **kw,
    )


class TestGitHubSource:
    @pytest.mark.asyncio
    async def test_query_and_headers(self):
        fake = FakeGitHub()
        async with fake.client() as http:
            await github(fake, http).search(strategy())

        search = fake.requests[0]
        assert search.url.path == "/search/users"
        assert search.url.params["q"] == "location:Austin language:Python type:user"
        assert search.url.params["per_page"] == "10"
        assert search.headers["user-agent"] == "RAP-Sourcing/1.0 (+test)"
        assert search.headers["accept"] == "application/vnd.github+json"
        assert "authorization" not in search.headers
        assert [r.url.path for r in fake.requests[1:]] == [
            "/users/octo-ada",
            "/users/octo-bo",
            "/users/octo-cy",
        ]

    @pytest.mark.asyncio
    async def test_token_is_sent_and_raises_default_cap(self):
        fake = FakeGitHub()
        async with fake.client() as http:
            source = github(fake, http, token="ghp_test")
            await source.search(strategy(max_results_per_provider=100))

        assert fake.requests[0].headers["authorization"] == "Bearer ghp_test"
        assert fake.requests[0].url.params["per_page"] == "50"
        assert GitHubSource(token="", max_profiles=0)._max_profiles == 15

    @pytest.mark.asyncio
    async def test_multi_word_city_is_quoted_and_framework_maps_to_language(self):
        fake = FakeGitHub()
        async with fake.client() as http:
            await github(fake, http).search(
                strategy(
                    locations=["San Francisco, CA"],
                    mandatory_skills=["Spring Boot", "Kafka"],
                    keywords=["Spring Boot"],
                )
            )
        assert fake.requests[0].url.params["q"] == 'location:"San Francisco" language:Java type:user'

    @pytest.mark.asyncio
    async def test_maps_profile_without_inventing(self):
        fake = FakeGitHub()
        async with fake.client() as http:
            results = await github(fake, http).search(strategy())

        ada, bo, cy = results
        assert ada.source == "GITHUB"
        assert ada.source_candidate_id == "octo-ada"
        assert ada.profile_url == "https://github.com/octo-ada"
        assert ada.full_name == "Ada Example"
        assert ada.email == "ada@example.dev"  # public on the profile
        assert ada.current_company == "acme"
        assert ada.location == "Austin, TX"
        assert ada.headline == "Backend engineer. FastAPI and PostgreSQL on AWS."
        assert ada.skills == ["Python", "FastAPI", "PostgreSQL", "AWS"]

        meta = ada.source_metadata
        assert meta["method"] == "OFFICIAL_API"
        assert meta["evidence"] == (
            "GitHub profile @octo-ada via REST user search (location:Austin language:Python)"
        )
        assert meta["handle"] == "octo-ada"
        assert meta["github"] == "https://github.com/octo-ada"
        assert meta["portfolio"] == "https://ada.example.dev"
        assert meta["linkedin"] is None
        assert meta["hireable"] is True
        assert meta["updated_at"] == "2026-09-30T10:00:00Z"
        assert meta["contact_policy"] == CONTACT_POLICY

        # No name set -> None (the login is the handle, never a name). No email.
        assert bo.full_name is None
        assert bo.email is None
        assert bo.source_metadata["handle"] == "octo-bo"
        # A LinkedIn URL in "blog" is LinkedIn, not a portfolio.
        assert bo.source_metadata["linkedin"] == "https://www.linkedin.com/in/bo-example"
        assert bo.source_metadata["portfolio"] is None
        assert bo.skills == ["Python"]

        assert cy.source_metadata["portfolio"] is None
        assert cy.source_metadata["hireable"] is False

    @pytest.mark.asyncio
    async def test_respects_max_results(self):
        fake = FakeGitHub()
        async with fake.client() as http:
            results = await github(fake, http).search(strategy(max_results_per_provider=2))

        assert [c.source_candidate_id for c in results] == ["octo-ada", "octo-bo"]
        assert len(fake.requests) == 3  # 1 search + 2 profiles

    @pytest.mark.asyncio
    async def test_stops_when_rate_limit_remaining_hits_zero(self):
        fake = FakeGitHub(exhaust_after=2)
        async with fake.client() as http:
            source = github(fake, http)
            results = await source.search(strategy())

        assert [c.source_candidate_id for c in results] == ["octo-ada", "octo-bo"]
        assert len(fake.requests) == 3  # the third profile is never requested
        assert source.notes and "X-RateLimit-Remaining: 0" in source.notes[0]
        assert "not retried" in source.notes[0]

    @pytest.mark.asyncio
    async def test_stops_on_403_with_partial_results(self):
        fake = FakeGitHub(refuse_after=1)
        async with fake.client() as http:
            source = github(fake, http)
            results = await source.search(strategy())

        assert [c.source_candidate_id for c in results] == ["octo-ada"]
        assert len(fake.requests) == 3  # search, ada, the refused bo — and no retry
        assert source.notes

    @pytest.mark.asyncio
    async def test_rate_limited_search_is_reported_as_failure(self):
        fake = FakeGitHub(search_status=403)
        async with fake.client() as http:
            with pytest.raises(GitHubRateLimitError):
                await github(fake, http).search(strategy())

            # Through the router it is an honest "unavailable", not "found nobody".
            [result] = await ProviderRouter([github(fake, http)]).search_all(strategy())
        assert result.succeeded is False
        assert result.error_code == "PROVIDER_ERROR"

    @pytest.mark.asyncio
    async def test_no_language_skill_means_no_request(self):
        fake = FakeGitHub()
        async with fake.client() as http:
            source = github(fake, http)
            results = await source.search(
                strategy(mandatory_skills=["Kubernetes"], keywords=["Kubernetes"])
            )
        assert results == []
        assert fake.requests == []
        assert source.notes

    def test_status_needs_no_credentials(self):
        status = GitHubSource(token="").status()
        assert status.name == "GITHUB"
        assert status.configured is True
        assert status.requires_credentials is False
        assert status.integration_state == "IMPLEMENTED"


class TestRouterRegistration:
    def test_public_sources_registered(self):
        from providers.router import build_router

        router = build_router(enabled=["internal", "hacker_news", "github"])
        assert [s.name for s in router.statuses()] == ["INTERNAL", "HACKER_NEWS", "GITHUB"]

    def test_missing_resume_inbox_module_is_skipped(self, monkeypatch):
        import sys

        from providers.router import build_router

        # A None entry makes `import providers.resume_inbox_source` raise ImportError.
        monkeypatch.setitem(sys.modules, "providers.resume_inbox_source", None)
        router = build_router(enabled=["internal", "resume_inbox"])
        assert [s.name for s in router.statuses()] == ["INTERNAL"]

    def test_default_providers_exclude_paid_and_defunct(self, monkeypatch):
        from shared.config import DEFAULT_SOURCING_PROVIDERS, _get_list

        monkeypatch.delenv("SOURCING_ENABLED_PROVIDERS", raising=False)
        enabled = _get_list("SOURCING_ENABLED_PROVIDERS", DEFAULT_SOURCING_PROVIDERS)

        assert enabled == ["internal", "hacker_news", "github", "resume_inbox"]
        assert "proxycurl" not in enabled and "pdl" not in enabled

    def test_proxycurl_status_says_it_shut_down(self):
        from providers.proxycurl_source import ProxycurlCandidateSource

        note = ProxycurlCandidateSource(credential="k").status().note
        assert "shut down on 2025-07-04" in note
