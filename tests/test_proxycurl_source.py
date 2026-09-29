"""
Proxycurl candidate-source adapter tests.

Runs the real ``search()`` path against ``httpx.MockTransport`` — real request
construction, auth header, params, JSON parsing and profile mapping; only the
socket is substituted. Mirrors ``test_provider_adapters.py``.
"""

from __future__ import annotations

import httpx
import pytest

from core.errors import ProviderNotConfiguredError
from core.search_strategy import SearchStrategy
from providers.proxycurl_source import ProxycurlCandidateSource


def strategy(**overrides) -> SearchStrategy:
    base = dict(
        requirement_id="req-1",
        job_titles=["Senior Java Developer"],
        mandatory_skills=["Java", "Spring Boot"],
        locations=["Dallas, TX"],
        keywords=["Java"],
        max_results_per_provider=10,
    )
    base.update(overrides)
    return SearchStrategy(**base)


def transport_returning(payload: dict, capture: dict = None):
    def handler(request: httpx.Request) -> httpx.Response:
        if capture is not None:
            capture["url"] = str(request.url)
            capture["headers"] = dict(request.headers)
            capture["params"] = dict(request.url.params)
        return httpx.Response(200, json=payload)

    return httpx.MockTransport(handler)


ENRICHED_PAYLOAD = {
    "results": [
        {
            "linkedin_profile_url": "https://www.linkedin.com/in/jane-doe",
            "profile": {
                "public_identifier": "jane-doe",
                "full_name": "Jane Doe",
                "first_name": "Jane",
                "last_name": "Doe",
                "headline": "Senior Java Engineer",
                "occupation": "Senior Java Engineer at Acme",
                "summary": "A decade building JVM services.",
                "city": "Dallas",
                "country_full_name": "United States",
                "experiences": [
                    {"company": "Acme", "title": "Senior Java Engineer", "starts_at": {"year": 2019}},
                    {"company": "Globex", "title": "Java Developer", "starts_at": {"year": 2015}},
                ],
                "education": [{"school": "UT Austin", "degree_name": "BS", "field_of_study": "CS"}],
                "skills": ["Java", "Spring Boot", "AWS"],
                "certifications": [{"name": "AWS SAA"}],
            },
        }
    ],
    "next_page": None,
}


class TestProxycurlAdapter:
    @pytest.mark.asyncio
    async def test_maps_enriched_profile(self):
        async with httpx.AsyncClient(transport=transport_returning(ENRICHED_PAYLOAD)) as http:
            source = ProxycurlCandidateSource(credential="pc-key", client=http)
            results = await source.search(strategy())

        assert len(results) == 1
        c = results[0]
        assert c.source == "LINKEDIN"  # provenance is the platform...
        assert c.source_metadata["via"] == "PROXYCURL"  # ...accessed via Proxycurl
        assert c.source_candidate_id == "jane-doe"
        assert c.profile_url == "https://www.linkedin.com/in/jane-doe"
        assert c.full_name == "Jane Doe"
        assert c.headline == "Senior Java Engineer"
        assert c.current_company == "Acme"
        assert c.skills == ["Java", "Spring Boot", "AWS"]
        assert c.education == ["UT Austin"]
        assert c.certifications == ["AWS SAA"]
        assert c.resume_text == "A decade building JVM services."
        # Career length estimated from the earliest experience (2015).
        assert c.total_experience is not None and c.total_experience >= 8
        # Contact data is not in the base profile.
        assert c.email is None and c.phone is None
        assert c.retrieved_at

    @pytest.mark.asyncio
    async def test_sends_bearer_token_and_enrich_param(self):
        capture = {}
        async with httpx.AsyncClient(
            transport=transport_returning({"results": []}, capture)
        ) as http:
            await ProxycurlCandidateSource(credential="pc-123", client=http).search(strategy())

        assert capture["headers"]["authorization"] == "Bearer pc-123"
        assert capture["params"]["enrich_profiles"] == "enrich"
        assert capture["params"]["current_role_title"] == "Senior Java Developer"
        assert capture["params"]["country"] == "US"

    @pytest.mark.asyncio
    async def test_result_without_profile_keeps_provenance(self):
        payload = {"results": [{"linkedin_profile_url": "https://linkedin.com/in/no-enrich"}]}
        async with httpx.AsyncClient(transport=transport_returning(payload)) as http:
            results = await ProxycurlCandidateSource(credential="k", client=http).search(strategy())

        assert len(results) == 1
        assert results[0].source_candidate_id == "https://linkedin.com/in/no-enrich"
        assert results[0].source_metadata["enriched"] is False

    @pytest.mark.asyncio
    async def test_refuses_without_credentials(self, monkeypatch):
        monkeypatch.delenv("PROXYCURL_API_KEY", raising=False)
        with pytest.raises(ProviderNotConfiguredError):
            await ProxycurlCandidateSource().search(strategy())

    @pytest.mark.asyncio
    async def test_unsearchable_strategy_makes_no_request(self):
        called = {"n": 0}

        def handler(request):
            called["n"] += 1
            return httpx.Response(200, json={"results": []})

        empty = SearchStrategy()  # no title, skills, or keywords
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
            results = await ProxycurlCandidateSource(credential="k", client=http).search(empty)

        assert results == []
        assert called["n"] == 0

    def test_credential_read_from_environment(self, monkeypatch):
        monkeypatch.setenv("PROXYCURL_API_KEY", "from-env")
        assert ProxycurlCandidateSource().configured is True

    def test_registered_in_external_providers(self):
        from providers.job_boards import EXTERNAL_PROVIDERS

        assert EXTERNAL_PROVIDERS.get("PROXYCURL") is ProxycurlCandidateSource
