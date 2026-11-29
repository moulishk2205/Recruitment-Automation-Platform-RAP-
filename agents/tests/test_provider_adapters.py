"""
External provider adapter execution tests.

The charter (§36) is explicit that sourcing is not complete merely because a
boolean query works or a mock returns rows — the adapter itself must execute.

These tests run each adapter's real ``search()`` path end to end against
``httpx.MockTransport``: real request construction, real auth headers, real
query parameters, real JSON parsing, real response mapping. Only the socket is
substituted. That is what makes these adapters INTEGRATION_READY rather than
aspirational — what is missing is commercial access, not code.
"""

from __future__ import annotations

import httpx
import pytest

from core.errors import ProviderNotConfiguredError
from core.search_strategy import build_search_strategy
from providers.job_boards import (
    DiceSource,
    IndeedSource,
    LinkedInSource,
    MonsterSource,
    NaukriSource,
)


@pytest.fixture()
def strategy(java_requirement):
    return build_search_strategy(java_requirement, requirement_id="req-1")


def transport_returning(payload: dict, capture: dict = None):
    """A MockTransport that records the request and returns ``payload``."""

    def handler(request: httpx.Request) -> httpx.Response:
        if capture is not None:
            capture["url"] = str(request.url)
            capture["headers"] = dict(request.headers)
            capture["params"] = dict(request.url.params)
        return httpx.Response(200, json=payload)

    return httpx.MockTransport(handler)


class TestDiceAdapter:
    @pytest.mark.asyncio
    async def test_executes_search_and_maps_response(self, strategy):
        capture = {}
        payload = {
            "candidates": [
                {
                    "candidateId": "d-100",
                    "name": "Dice Person",
                    "email": "Dice.Person@Example.com",
                    "phone": "555-010-0100",
                    "location": "Chennai",
                    "title": "Senior Java Developer",
                    "currentEmployer": "Acme",
                    "yearsExperience": 6,
                    "skills": ["Java", "Spring Boot"],
                    "education": ["B.E"],
                    "workAuthorization": "US_CITIZEN",
                    "employmentType": "W2",
                    "profileUrl": "https://dice.com/p/100",
                    "resumeText": "Java developer resume",
                }
            ]
        }

        async with httpx.AsyncClient(
            transport=transport_returning(payload, capture)
        ) as http:
            source = DiceSource(credential="dice-key", client=http)
            results = await source.search(strategy)

        assert len(results) == 1
        candidate = results[0]

        assert candidate.source == "DICE"
        assert candidate.source_candidate_id == "d-100"
        assert candidate.full_name == "Dice Person"
        assert candidate.total_experience == 6.0
        assert candidate.skills == ["Java", "Spring Boot"]
        assert candidate.work_authorization == "US_CITIZEN"
        assert candidate.profile_url == "https://dice.com/p/100"
        # Provenance is stamped automatically.
        assert candidate.retrieved_at

    @pytest.mark.asyncio
    async def test_sends_api_key_header_not_bearer(self, strategy):
        """Dice authenticates with X-Api-Key, not a bearer token."""
        capture = {}
        async with httpx.AsyncClient(
            transport=transport_returning({"candidates": []}, capture)
        ) as http:
            await DiceSource(credential="dice-key", client=http).search(strategy)

        assert capture["headers"]["x-api-key"] == "dice-key"
        assert "authorization" not in capture["headers"]

    @pytest.mark.asyncio
    async def test_sends_query_and_limit_parameters(self, strategy):
        capture = {}
        async with httpx.AsyncClient(
            transport=transport_returning({"candidates": []}, capture)
        ) as http:
            await DiceSource(credential="k", client=http).search(strategy)

        assert "Java" in capture["params"]["q"]
        assert capture["params"]["limit"] == str(strategy.max_results_per_provider)
        assert capture["params"]["location"] == "Chennai"

    @pytest.mark.asyncio
    async def test_skips_rows_without_an_id(self, strategy):
        """A row with no stable id cannot be deduplicated or traced back."""
        payload = {"candidates": [{"name": "No Id"}, {"candidateId": "ok", "name": "Fine"}]}
        async with httpx.AsyncClient(transport=transport_returning(payload)) as http:
            results = await DiceSource(credential="k", client=http).search(strategy)

        assert len(results) == 1
        assert results[0].source_candidate_id == "ok"

    @pytest.mark.asyncio
    async def test_one_bad_row_does_not_lose_the_page(self, strategy):
        payload = {
            "candidates": [
                {"candidateId": "a", "yearsExperience": "not-a-number"},
                {"candidateId": "b", "name": "Good"},
            ]
        }
        async with httpx.AsyncClient(transport=transport_returning(payload)) as http:
            results = await DiceSource(credential="k", client=http).search(strategy)

        # The bad value coerces to None rather than raising; both rows survive.
        assert len(results) == 2

    @pytest.mark.asyncio
    async def test_http_error_propagates_to_the_router(self, strategy):
        transport = httpx.MockTransport(lambda r: httpx.Response(500))
        async with httpx.AsyncClient(transport=transport) as http:
            with pytest.raises(httpx.HTTPStatusError):
                await DiceSource(credential="k", client=http).search(strategy)


class TestLinkedInAdapter:
    @pytest.mark.asyncio
    async def test_executes_and_maps_response(self, strategy):
        payload = {
            "elements": [
                {
                    "id": "li-1",
                    "firstName": "Lin",
                    "lastName": "Kedin",
                    "headline": "Java Engineer",
                    "locationName": "Chennai",
                    "currentCompany": "Acme",
                    "yearsOfExperience": 7,
                    "skills": ["Java", "AWS"],
                    "publicProfileUrl": "https://linkedin.com/in/linkedin",
                }
            ]
        }
        async with httpx.AsyncClient(transport=transport_returning(payload)) as http:
            results = await LinkedInSource(credential="tok", client=http).search(strategy)

        assert results[0].source == "LINKEDIN"
        assert results[0].full_name == "Lin Kedin"
        assert results[0].total_experience == 7.0

    @pytest.mark.asyncio
    async def test_sends_bearer_token(self, strategy):
        capture = {}
        async with httpx.AsyncClient(
            transport=transport_returning({"elements": []}, capture)
        ) as http:
            await LinkedInSource(credential="tok-123", client=http).search(strategy)

        assert capture["headers"]["authorization"] == "Bearer tok-123"


class TestMonsterIndeedNaukriAdapters:
    @pytest.mark.asyncio
    async def test_monster_maps_response(self, strategy):
        payload = {
            "resumes": [
                {
                    "resumeId": "m-1",
                    "candidateName": "Monster Person",
                    "experienceYears": 5,
                    "skills": "Java, Spring Boot",
                    "resumeBody": "resume text",
                }
            ]
        }
        async with httpx.AsyncClient(transport=transport_returning(payload)) as http:
            results = await MonsterSource(credential="k", client=http).search(strategy)

        assert results[0].source == "MONSTER"
        # A comma-delimited string must coerce to a list.
        assert results[0].skills == ["Java", "Spring Boot"]

    @pytest.mark.asyncio
    async def test_indeed_maps_response(self, strategy):
        payload = {"results": [{"id": "i-1", "name": "Indeed Person", "skills": ["Java"]}]}
        async with httpx.AsyncClient(transport=transport_returning(payload)) as http:
            results = await IndeedSource(credential="k", client=http).search(strategy)

        assert results[0].source == "INDEED"
        assert results[0].full_name == "Indeed Person"

    @pytest.mark.asyncio
    async def test_naukri_maps_notice_period(self, strategy):
        """Naukri serves the Indian market: notice period, not visa/tax term."""
        payload = {
            "profiles": [
                {
                    "profileId": "n-1",
                    "name": "Naukri Person",
                    "keySkills": ["Java"],
                    "noticePeriod": "60 Days",
                    "totalExperience": 4,
                }
            ]
        }
        async with httpx.AsyncClient(transport=transport_returning(payload)) as http:
            results = await NaukriSource(credential="k", client=http).search(strategy)

        assert results[0].source == "NAUKRI"
        assert results[0].notice_period == "60 Days"


class TestAdapterGuards:
    @pytest.mark.asyncio
    @pytest.mark.parametrize(
        "cls", [LinkedInSource, DiceSource, MonsterSource, IndeedSource, NaukriSource]
    )
    async def test_all_refuse_without_credentials(self, cls, strategy, monkeypatch):
        for env in cls.CREDENTIAL_ENV:
            monkeypatch.delenv(env, raising=False)

        with pytest.raises(ProviderNotConfiguredError):
            await cls().search(strategy)

    @pytest.mark.asyncio
    async def test_unsearchable_strategy_returns_empty_without_calling_out(self):
        """No title and no skills means no request should be made at all."""
        from shared.schemas import RequirementSchema

        called = {"n": 0}

        def handler(request):
            called["n"] += 1
            return httpx.Response(200, json={"candidates": []})

        empty = build_search_strategy(RequirementSchema())
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
            results = await DiceSource(credential="k", client=http).search(empty)

        assert results == []
        assert called["n"] == 0

    @pytest.mark.asyncio
    async def test_missing_results_key_yields_empty_list(self, strategy):
        async with httpx.AsyncClient(transport=transport_returning({})) as http:
            assert await DiceSource(credential="k", client=http).search(strategy) == []

    def test_credentials_are_read_from_environment(self, monkeypatch):
        monkeypatch.setenv("DICE_API_KEY", "from-env")
        assert DiceSource().configured is True

    def test_credential_precedence_order(self, monkeypatch):
        monkeypatch.delenv("LINKEDIN_ACCESS_TOKEN", raising=False)
        monkeypatch.setenv("LINKEDIN_API_KEY", "fallback")
        assert LinkedInSource().configured is True
