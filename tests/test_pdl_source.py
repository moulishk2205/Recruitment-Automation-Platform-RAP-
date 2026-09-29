"""
People Data Labs candidate-source adapter tests.

Runs the real ``search()`` against ``httpx.MockTransport`` — real POST body,
X-Api-Key header, response parsing and mapping; only the socket is substituted.
"""

from __future__ import annotations

import json

import httpx
import pytest

from core.errors import ProviderNotConfiguredError
from core.search_strategy import SearchStrategy
from providers.pdl_source import PdlCandidateSource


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


def transport(payload: dict, status: int = 200, capture: dict = None):
    def handler(request: httpx.Request) -> httpx.Response:
        if capture is not None:
            capture["method"] = request.method
            capture["headers"] = dict(request.headers)
            try:
                capture["body"] = json.loads(request.content.decode())
            except Exception:  # noqa: BLE001
                capture["body"] = None
        return httpx.Response(status, json=payload)

    return httpx.MockTransport(handler)


PERSON = {
    "id": "abc_0000",
    "full_name": "jane doe",
    "first_name": "jane",
    "last_name": "doe",
    "job_title": "senior java developer",
    "job_company_name": "acme",
    "location_name": "dallas, texas, united states",
    "location_country": "united states",
    "linkedin_url": "linkedin.com/in/jane-doe",
    "work_email": "jane@acme.com",
    "phone_numbers": ["+1-214-555-0100"],
    "emails": [{"address": "jane.doe@gmail.com", "type": "personal"}],
    "skills": ["java", "spring boot", "aws"],
    "inferred_years_experience": 9,
    "education": [{"school": {"name": "UT Austin"}, "degrees": ["bachelors"]}],
    "job_summary": "Builds JVM services.",
}
OK_PAYLOAD = {"status": 200, "data": [PERSON], "total": 1, "scroll_token": "x"}


class TestPdlAdapter:
    @pytest.mark.asyncio
    async def test_maps_person_record(self):
        async with httpx.AsyncClient(transport=transport(OK_PAYLOAD)) as http:
            results = await PdlCandidateSource(credential="pdl-key", client=http).search(strategy())

        assert len(results) == 1
        c = results[0]
        assert c.source == "PDL"
        assert c.source_metadata["via"] == "PEOPLE_DATA_LABS"
        assert c.source_candidate_id == "abc_0000"
        assert c.full_name == "jane doe"
        assert c.current_company == "acme"
        assert c.current_designation == "senior java developer"
        assert c.total_experience == 9.0
        assert c.skills == ["java", "spring boot", "aws"]
        assert c.education == ["UT Austin"]
        assert c.profile_url == "https://linkedin.com/in/jane-doe"
        assert c.email == "jane@acme.com"  # work_email preferred
        assert c.phone == "+1-214-555-0100"

    @pytest.mark.asyncio
    async def test_posts_us_query_with_api_key_header(self):
        capture = {}
        async with httpx.AsyncClient(transport=transport({"status": 200, "data": []}, capture=capture)) as http:
            await PdlCandidateSource(credential="pdl-123", client=http).search(strategy())

        assert capture["method"] == "POST"
        assert capture["headers"]["x-api-key"] == "pdl-123"
        must = capture["body"]["query"]["bool"]["must"]
        assert {"term": {"location_country": "united states"}} in must
        assert capture["body"]["size"] == 10

    @pytest.mark.asyncio
    async def test_drops_non_us_records(self):
        payload = {
            "status": 200,
            "data": [
                PERSON,
                {**PERSON, "id": "ca_1", "location_country": "canada"},
            ],
            "total": 2,
        }
        async with httpx.AsyncClient(transport=transport(payload)) as http:
            results = await PdlCandidateSource(credential="k", client=http).search(strategy())
        assert len(results) == 1
        assert results[0].source_candidate_id == "abc_0000"

    @pytest.mark.asyncio
    async def test_404_means_no_matches_not_error(self):
        async with httpx.AsyncClient(transport=transport({"status": 404}, status=404)) as http:
            results = await PdlCandidateSource(credential="k", client=http).search(strategy())
        assert results == []

    @pytest.mark.asyncio
    async def test_refuses_without_credentials(self, monkeypatch):
        for env in PdlCandidateSource.CREDENTIAL_ENV:
            monkeypatch.delenv(env, raising=False)
        with pytest.raises(ProviderNotConfiguredError):
            await PdlCandidateSource().search(strategy())

    def test_registered_in_external_providers(self):
        from providers.job_boards import EXTERNAL_PROVIDERS

        assert EXTERNAL_PROVIDERS.get("PDL") is PdlCandidateSource
