"""
Sourcing tests: providers, routing, partial failure, ingestion, deduplication.

The behaviours that matter most here are the failure modes. A provider that
times out, a credential that is missing, two records that are (or are not) the
same person — these decide whether a recruiter sees an honest picture.
"""

from __future__ import annotations

import asyncio
from typing import List

import pytest

from core.dedup import (
    deduplicate,
    find_possible_duplicates,
    normalize_phone,
    normalize_profile_url,
)
from core.errors import ProviderNotConfiguredError
from core.ingestion import ingest, normalize_candidate, validate_candidate
from core.search_strategy import build_search_strategy
from providers.base import CandidateSource, SourcedCandidate
from providers.internal_provider import InternalCandidateSource
from providers.job_boards import DiceSource, LinkedInSource
from providers.router import ProviderRouter, build_router
from tests.fakes import FakeCandidateSource


def make_candidate(**overrides) -> SourcedCandidate:
    base = dict(
        source="MOCK",
        source_candidate_id="c1",
        full_name="Test Person",
        email="test@example.com",
        skills=["Java"],
    )
    base.update(overrides)
    return SourcedCandidate(**base)


# =============================================================================
# Providers
# =============================================================================


class TestFakeCandidateSource:
    """The test-only fake other tests rely on (see tests/fakes.py)."""

    @pytest.mark.asyncio
    async def test_returns_candidates(self, java_requirement):
        strategy = build_search_strategy(java_requirement)
        results = await FakeCandidateSource(count=6).search(strategy)

        assert len(results) == 6
        assert all(c.source == "MOCK" for c in results)

    @pytest.mark.asyncio
    async def test_every_candidate_is_labelled_synthetic(self, java_requirement):
        """Fake data must be impossible to mistake for real candidates."""
        strategy = build_search_strategy(java_requirement)
        results = await FakeCandidateSource(count=3).search(strategy)

        for candidate in results:
            assert candidate.source_metadata["synthetic"] is True
            assert "MOCK" in candidate.source_metadata["warning"]
            # example.com is IANA-reserved and cannot resolve to a real person.
            assert "example.com" in candidate.profile_url

    @pytest.mark.asyncio
    async def test_is_deterministic(self, java_requirement):
        strategy = build_search_strategy(java_requirement)
        first = await FakeCandidateSource(count=4).search(strategy)
        second = await FakeCandidateSource(count=4).search(strategy)
        assert [c.source_candidate_id for c in first] == [
            c.source_candidate_id for c in second
        ]

    @pytest.mark.asyncio
    async def test_empty_strategy_returns_nothing(self):
        from shared.schemas import RequirementSchema

        strategy = build_search_strategy(RequirementSchema())
        assert await FakeCandidateSource().search(strategy) == []

    @pytest.mark.asyncio
    async def test_spans_strong_and_weak_matches(self, java_requirement):
        """A uniform pool would let a broken ranker look correct."""
        strategy = build_search_strategy(java_requirement)
        results = await FakeCandidateSource(count=6).search(strategy)
        buckets = {c.source_metadata["match_bucket"] for c in results}
        assert {"strong", "weak"} <= buckets


class TestExternalProviders:
    def test_unconfigured_without_credentials(self, monkeypatch):
        monkeypatch.delenv("LINKEDIN_ACCESS_TOKEN", raising=False)
        monkeypatch.delenv("LINKEDIN_API_KEY", raising=False)
        assert LinkedInSource().configured is False

    def test_configured_with_credential(self):
        assert DiceSource(credential="test-key").configured is True

    @pytest.mark.asyncio
    async def test_unconfigured_raises_rather_than_returning_empty(
        self, java_requirement, monkeypatch
    ):
        """
        The critical distinction: "not searched" must never look like
        "searched and found nobody".
        """
        monkeypatch.delenv("LINKEDIN_ACCESS_TOKEN", raising=False)
        monkeypatch.delenv("LINKEDIN_API_KEY", raising=False)

        strategy = build_search_strategy(java_requirement)
        with pytest.raises(ProviderNotConfiguredError):
            await LinkedInSource().search(strategy)

    def test_status_reports_requires_credentials(self, monkeypatch):
        monkeypatch.delenv("DICE_API_KEY", raising=False)
        status = DiceSource().status()
        assert status.integration_state == "REQUIRES_CREDENTIALS"
        assert status.configured is False

    def test_status_never_leaks_the_credential(self):
        status = DiceSource(credential="super-secret-key").status()
        assert "super-secret-key" not in status.model_dump_json()


class TestInternalProvider:
    @pytest.mark.asyncio
    async def test_searches_injected_pool(self, java_requirement):
        pool = [
            make_candidate(source="INTERNAL", source_candidate_id="i1", skills=["Java"]),
            make_candidate(
                source="INTERNAL", source_candidate_id="i2", skills=["COBOL"]
            ),
        ]
        strategy = build_search_strategy(java_requirement)
        results = await InternalCandidateSource(pool=pool).search(strategy)

        ids = {c.source_candidate_id for c in results}
        assert "i1" in ids
        assert "i2" not in ids  # no overlapping skill

    @pytest.mark.asyncio
    async def test_reader_is_the_database_team_seam(self, java_requirement):
        """The reader callable is what the DB team implements later."""
        called = {}

        def reader(strategy):
            called["strategy"] = strategy
            return [make_candidate(source="INTERNAL", source_candidate_id="db-1")]

        strategy = build_search_strategy(java_requirement)
        results = await InternalCandidateSource(reader=reader).search(strategy)

        assert called["strategy"] is strategy
        assert results[0].source_candidate_id == "db-1"

    @pytest.mark.asyncio
    async def test_empty_pool_is_valid_not_an_error(self, java_requirement):
        strategy = build_search_strategy(java_requirement)
        assert await InternalCandidateSource(pool=[]).search(strategy) == []


# =============================================================================
# Router
# =============================================================================


class SlowProvider(CandidateSource):
    NAME = "SLOW"
    REQUIRES_CREDENTIALS = False

    @property
    def configured(self):
        return True

    async def search(self, strategy):
        await asyncio.sleep(5)
        return []


class BrokenProvider(CandidateSource):
    NAME = "BROKEN"
    REQUIRES_CREDENTIALS = False

    @property
    def configured(self):
        return True

    async def search(self, strategy):
        raise RuntimeError("upstream exploded with key sk-secret-12345")


class TestProviderRouter:
    @pytest.mark.asyncio
    async def test_partial_failure_still_returns_results(self, java_requirement):
        """
        The defining behaviour: one bad provider must not lose the whole run.
        """
        router = ProviderRouter(
            [FakeCandidateSource(count=3), BrokenProvider()]
        )
        results = await router.search_all(build_search_strategy(java_requirement))

        by_name = {r.provider: r for r in results}
        assert by_name["MOCK"].succeeded is True
        assert by_name["MOCK"].count == 3
        assert by_name["BROKEN"].succeeded is False
        assert by_name["BROKEN"].error_code == "PROVIDER_ERROR"

    @pytest.mark.asyncio
    async def test_provider_error_message_does_not_leak_secrets(
        self, java_requirement
    ):
        router = ProviderRouter([BrokenProvider()])
        results = await router.search_all(build_search_strategy(java_requirement))
        assert "sk-secret-12345" not in (results[0].error or "")

    @pytest.mark.asyncio
    async def test_timeout_is_recorded_not_raised(self, java_requirement):
        router = ProviderRouter([SlowProvider()], timeout_seconds=0.05)
        results = await router.search_all(build_search_strategy(java_requirement))

        assert results[0].succeeded is False
        assert results[0].error_code == "PROVIDER_TIMEOUT"

    @pytest.mark.asyncio
    async def test_unconfigured_provider_is_reported_distinctly(
        self, java_requirement, monkeypatch
    ):
        monkeypatch.delenv("MONSTER_API_KEY", raising=False)
        from providers.job_boards import MonsterSource

        router = ProviderRouter([MonsterSource()])
        results = await router.search_all(build_search_strategy(java_requirement))

        assert results[0].error_code == "PROVIDER_NOT_CONFIGURED"
        assert results[0].count == 0

    @pytest.mark.asyncio
    async def test_runs_providers_concurrently(self, java_requirement):
        """Fan-out must be parallel, or N providers cost N times as long."""
        import time

        class Delayed(FakeCandidateSource):
            NAME = "DELAYED"

            async def search(self, strategy):
                await asyncio.sleep(0.15)
                return await super().search(strategy)

        router = ProviderRouter([Delayed(2), Delayed(2), Delayed(2)])
        started = time.perf_counter()
        await router.search_all(build_search_strategy(java_requirement))
        elapsed = time.perf_counter() - started

        # Sequential would be ~0.45s; concurrent is ~0.15s.
        assert elapsed < 0.35

    def test_build_router_skips_unknown_names(self):
        router = build_router(enabled=["internal", "not-a-real-provider"])
        assert [p.NAME for p in router.providers] == ["INTERNAL"]

    def test_build_router_never_builds_a_synthetic_source(self):
        """The runtime has no mock provider; `mock` is just an unknown name."""
        router = build_router(enabled=["mock"])
        assert router.providers == []

    def test_build_router_reports_provider_states(self, monkeypatch):
        monkeypatch.delenv("LINKEDIN_ACCESS_TOKEN", raising=False)
        monkeypatch.delenv("LINKEDIN_API_KEY", raising=False)

        router = build_router(enabled=["internal", "linkedin"])
        states = {s.name: s.integration_state for s in router.statuses()}

        assert states["INTERNAL"] == "IMPLEMENTED"
        assert states["LINKEDIN"] == "REQUIRES_CREDENTIALS"


# =============================================================================
# Deduplication
# =============================================================================


class TestDeduplication:
    def test_merges_on_email(self):
        results = deduplicate(
            [
                make_candidate(source="LINKEDIN", source_candidate_id="l1"),
                make_candidate(source="DICE", source_candidate_id="d1"),
            ]
        )
        assert len(results) == 1
        assert results[0].duplicate_count == 1
        assert {s.source for s in results[0].sources} == {"LINKEDIN", "DICE"}

    def test_merges_on_phone_across_formats(self):
        results = deduplicate(
            [
                make_candidate(
                    source="LINKEDIN", source_candidate_id="l1",
                    email=None, phone="+1 (555) 010-0100",
                ),
                make_candidate(
                    source="DICE", source_candidate_id="d1",
                    email=None, phone="5550100100",
                ),
            ]
        )
        assert len(results) == 1
        assert "phone" in str(results[0].matched_fields) or results[0].duplicate_count == 1

    def test_merges_on_profile_url_ignoring_scheme_and_query(self):
        results = deduplicate(
            [
                make_candidate(
                    source="LINKEDIN", source_candidate_id="l1", email=None,
                    profile_url="https://www.linkedin.com/in/someone/",
                ),
                make_candidate(
                    source="INTERNAL", source_candidate_id="i1", email=None,
                    profile_url="http://linkedin.com/in/someone?ref=x",
                ),
            ]
        )
        assert len(results) == 1

    def test_does_not_merge_different_people(self):
        """
        The dangerous failure. Two people sharing a name, employer and city must
        stay separate — merging them attaches one person's contact details to
        another's history.
        """
        results = deduplicate(
            [
                make_candidate(
                    source="LINKEDIN", source_candidate_id="l1",
                    full_name="John Smith", email="john.smith.1@example.com",
                    current_company="Acme", location="Chennai",
                ),
                make_candidate(
                    source="DICE", source_candidate_id="d1",
                    full_name="John Smith", email="john.smith.2@example.com",
                    current_company="Acme", location="Chennai",
                ),
            ]
        )
        assert len(results) == 2

    def test_name_alone_never_merges(self):
        results = deduplicate(
            [
                make_candidate(
                    source="A", source_candidate_id="1",
                    full_name="Jane Doe", email=None, phone=None, profile_url=None,
                ),
                make_candidate(
                    source="B", source_candidate_id="2",
                    full_name="Jane Doe", email=None, phone=None, profile_url=None,
                ),
            ]
        )
        assert len(results) == 2

    def test_near_duplicates_are_flagged_for_review_not_merged(self):
        results = deduplicate(
            [
                make_candidate(
                    source="A", source_candidate_id="1", full_name="Jane Doe",
                    email=None, current_company="Acme", location="Chennai",
                ),
                make_candidate(
                    source="B", source_candidate_id="2", full_name="Jane Doe",
                    email=None, current_company="Acme", location="Chennai",
                ),
            ]
        )
        assert len(results) == 2
        assert len(find_possible_duplicates(results)) == 1

    def test_merge_unions_skills_and_preserves_provenance(self):
        results = deduplicate(
            [
                make_candidate(source="LINKEDIN", source_candidate_id="l1", skills=["Java"]),
                make_candidate(source="DICE", source_candidate_id="d1", skills=["AWS"]),
            ]
        )
        merged = results[0].candidate
        assert set(merged.skills) == {"Java", "AWS"}
        assert len(results[0].sources) == 2
        assert "merged_from" in merged.source_metadata

    def test_merge_fills_gaps_without_overwriting(self):
        results = deduplicate(
            [
                make_candidate(
                    source="A", source_candidate_id="1",
                    full_name="Real Name", phone=None,
                ),
                make_candidate(
                    source="B", source_candidate_id="2",
                    full_name="Other Name", phone="+1 555 010 0199",
                ),
            ]
        )
        merged = results[0].candidate
        # First non-empty wins; the existing name is not overwritten.
        assert merged.full_name == "Real Name"
        assert merged.phone == "+1 555 010 0199"

    def test_transitive_merging(self):
        """A~B by email and B~C by phone should put all three together."""
        results = deduplicate(
            [
                make_candidate(source="A", source_candidate_id="1", email="x@example.com", phone=None),
                make_candidate(source="B", source_candidate_id="2", email="x@example.com", phone="+1 555 010 0100"),
                make_candidate(source="C", source_candidate_id="3", email=None, phone="+1 555 010 0100"),
            ]
        )
        assert len(results) == 1
        assert results[0].duplicate_count == 2

    def test_singleton_has_full_confidence(self):
        results = deduplicate([make_candidate()])
        assert results[0].confidence == 1.0
        assert results[0].is_merged is False

    def test_empty_input(self):
        assert deduplicate([]) == []


class TestIdentifierNormalisation:
    @pytest.mark.parametrize(
        "raw", ["+1 (555) 010-0100", "555-010-0100", "5550100100", "+1 555 010 0100"]
    )
    def test_phone_formats_converge(self, raw):
        assert normalize_phone(raw) == "5550100100"

    def test_short_phone_rejected(self):
        """A 4-digit extension would collide across many people."""
        assert normalize_phone("1234") is None

    def test_profile_url_normalisation(self):
        assert normalize_profile_url(
            "HTTPS://www.LinkedIn.com/in/Someone/?utm=x#top"
        ) == "linkedin.com/in/someone"


# =============================================================================
# Ingestion
# =============================================================================


class TestIngestion:
    def test_rejects_record_without_provenance(self):
        candidate = make_candidate()
        candidate.source_candidate_id = ""
        assert validate_candidate(candidate) is not None

    def test_rejects_record_with_no_identity(self):
        candidate = make_candidate(full_name=None, email=None, profile_url=None)
        assert "identifying" in validate_candidate(candidate)

    def test_rejects_record_with_no_substance(self):
        candidate = make_candidate(
            skills=[], resume_text=None, current_designation=None, headline=None
        )
        assert "professional" in validate_candidate(candidate)

    def test_accepts_a_usable_record(self):
        assert validate_candidate(make_candidate()) is None

    def test_normalisation_canonicalises_skills_and_keeps_raw(self):
        candidate = make_candidate(skills=["React.js", "ReactJS", "Python"])
        normalised = normalize_candidate(candidate)

        assert len(normalised.skills) == 2  # react + python
        assert normalised.source_metadata["raw_skills"] == [
            "React.js", "ReactJS", "Python",
        ]

    def test_normalisation_maps_us_staffing_enums(self):
        candidate = make_candidate(work_authorization="USC", tax_term="Corp to Corp")
        normalised = normalize_candidate(candidate)

        assert normalised.work_authorization == "US_CITIZEN"
        assert normalised.tax_term == "C2C"
        assert normalised.source_metadata["raw_work_authorization"] == "USC"

    def test_unrecognised_enum_becomes_none_not_passed_through(self):
        candidate = make_candidate(work_authorization="Martian Visa")
        assert normalize_candidate(candidate).work_authorization is None

    def test_full_pipeline_reports_honestly(self):
        from providers.base import ProviderSearchResult

        results = [
            ProviderSearchResult(
                provider="LINKEDIN",
                succeeded=True,
                candidates=[
                    make_candidate(source="LINKEDIN", source_candidate_id="l1"),
                    # Duplicate of l1 by email.
                    make_candidate(source="LINKEDIN", source_candidate_id="l2"),
                    # Unusable.
                    make_candidate(
                        source="LINKEDIN", source_candidate_id="l3",
                        full_name=None, email=None, profile_url=None,
                    ),
                ],
            ),
            ProviderSearchResult(
                provider="DICE", succeeded=False, error="timeout",
                error_code="PROVIDER_TIMEOUT",
            ),
        ]

        result = ingest(results)

        assert result.report.received == 3
        assert result.report.rejected == 1
        assert result.report.canonical == 1
        assert result.report.merged == 1
        assert result.report.rejection_reasons
