"""
Provenance end to end: sourcing -> dedupe -> ranking -> AiJob.output.

Before this, provenance was carried by ingestion and then dropped when a
canonical candidate was projected onto ``ResumeSchema`` for scoring, so the
ranked output could not say where anyone was found. These tests follow one
candidate's provenance through every stage, including a two-source merge.

No network and no LLM: the public-source records come from in-test providers
(the router pattern used throughout tests/test_sourcing.py), the inbox reads a
temp folder with a scripted parser, and every scoring stage is deterministic.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Dict, List

import pytest

from agents.sourcing_agent.agent import SourcingAgent
from api.routes.extensions import _serialise_orchestration
from core.dedup import CandidateProvenance, deduplicate
from core.ingestion import to_resume_schema
from orchestrator.recruitment_orchestrator import RecruitmentOrchestrator
from providers.base import CandidateSource, SourcedCandidate
from providers.resume_inbox_source import ResumeInboxSource
from providers.router import ProviderRouter
from shared.schemas import RequirementSchema, ResumeSchema

PROVENANCE_KEYS = {
    "source", "sourceCandidateId", "sourceUrl", "retrievedAt", "method", "evidence",
}
CANDIDATE_PROVENANCE_KEYS = {
    "source", "sourceCandidateId", "sourceUrl", "sourcedAt", "handle", "github",
    "linkedin", "provenance",
}

HN_ITEM = "https://news.ycombinator.com/item?id=41000001"
HN_EVIDENCE = (
    "Ask HN: Who wants to be hired? (October 2026), comment by jdoe-example"
)
GH_EVIDENCE = (
    "GitHub profile @jdoe-example via REST user search "
    "(location:Austin language:Python)"
)


class StaticSource(CandidateSource):
    """A provider returning fixed records — the shape A1's adapters produce."""

    REQUIRES_CREDENTIALS = False

    def __init__(self, name: str, candidates: List[SourcedCandidate]) -> None:
        self.NAME = name
        self._candidates = candidates

    @property
    def configured(self) -> bool:
        return True

    async def search(self, strategy):
        return [c.model_copy(deep=True) for c in self._candidates]


def hn_record(**overrides) -> SourcedCandidate:
    base = dict(
        source="HACKER_NEWS",
        source_candidate_id="41000001",
        profile_url=HN_ITEM,
        retrieved_at="2026-10-14T09:00:00.000Z",
        source_metadata={
            "method": "PUBLIC_PAGE",
            "evidence": HN_EVIDENCE,
            "handle": "jdoe-example",
        },
        full_name=None,  # HN gives a username, not a name
        email="jdoe@example.com",
        location="Austin, TX",
        skills=["Python", "Django"],
        resume_text="Python/Django engineer, open to remote. jdoe@example.com",
    )
    base.update(overrides)
    return SourcedCandidate(**base)


def github_record(**overrides) -> SourcedCandidate:
    base = dict(
        source="GITHUB",
        source_candidate_id="jdoe-example",
        profile_url="https://github.com/jdoe-example",
        retrieved_at="2026-10-14T09:00:05.000Z",
        source_metadata={
            "method": "OFFICIAL_API",
            "evidence": GH_EVIDENCE,
            "handle": "jdoe-example",
        },
        full_name=None,
        email="jdoe@example.com",  # same person: merges with the HN record
        skills=["Python", "AWS"],
    )
    base.update(overrides)
    return SourcedCandidate(**base)


def nameless_hn_record() -> SourcedCandidate:
    return hn_record(
        source_candidate_id="41000002",
        profile_url="https://news.ycombinator.com/item?id=41000002",
        source_metadata={
            "method": "PUBLIC_PAGE",
            "evidence": "Ask HN: Who wants to be hired? (October 2026), comment by sk-example",
            "handle": "sk-example",
            # Not a LinkedIn URL, whatever the key says.
            "linkedin": "https://example.com/linkedin.com/in/sk",
        },
        email="sk@example.com",
        skills=["Python"],
    )


INBOX_TEXT = (
    "Priya Example\nPython Engineer\npriya@example.org\n"
    "linkedin.com/in/priya-example\nSkills: Python, FastAPI\n"
)


def inbox_parser(text: str) -> ResumeSchema:
    assert "priya@example.org" in text
    return ResumeSchema(
        full_name="Priya Example",
        email="priya@example.org",
        skills=["Python", "FastAPI"],
        linkedin="linkedin.com/in/priya-example",
    )


@pytest.fixture()
def python_requirement() -> RequirementSchema:
    return RequirementSchema(
        job_title="Python Developer",
        mandatory_skills=["Python"],
        preferred_skills=["AWS"],
        experience_min=0,
    )


@pytest.fixture()
def inbox(tmp_path) -> Path:
    path = tmp_path / "inbox" / "email" / "priya_resume.txt"
    path.parent.mkdir(parents=True)
    path.write_text(INBOX_TEXT)
    return tmp_path / "inbox"


async def run_pipeline(requirement, inbox: Path, cache: Path) -> Dict:
    router = ProviderRouter(
        [
            StaticSource("HACKER_NEWS", [hn_record(), nameless_hn_record()]),
            StaticSource("GITHUB", [github_record()]),
            ResumeInboxSource(inbox_dir=inbox, cache_dir=cache, parser=inbox_parser),
        ]
    )
    orchestrator = RecruitmentOrchestrator(sourcing_agent=SourcingAgent(router=router))
    result = await orchestrator.run(requirement, requirement_id="req-prov-1")
    assert result.stages_completed == ["sourcing", "compliance", "matching", "ranking"]
    return _serialise_orchestration(result)


def ranked_by_email(output: Dict) -> Dict[str, Dict]:
    return {c["email"]: c for c in output["rankedCandidates"]}


# =============================================================================
# Full flow
# =============================================================================


class TestProvenanceSurvivesThePipeline:
    @pytest.mark.asyncio
    async def test_every_ranked_candidate_carries_the_contract_fields(
        self, python_requirement, inbox, tmp_path
    ):
        output = await run_pipeline(python_requirement, inbox, tmp_path / "cache")

        assert output["candidateCount"] == 3  # HN+GitHub merged, HN-only, inbox
        assert output["ingestion"]["merged"] == 1

        for candidate in output["rankedCandidates"]:
            assert CANDIDATE_PROVENANCE_KEYS <= set(candidate)
            assert candidate["provenance"], candidate["email"]
            for entry in candidate["provenance"]:
                assert set(entry) == PROVENANCE_KEYS
            # The primary source is the first provenance entry.
            first = candidate["provenance"][0]
            assert candidate["source"] == first["source"]
            assert candidate["sourceCandidateId"] == first["sourceCandidateId"]
            assert candidate["sourceUrl"] == first["sourceUrl"]
            assert candidate["sourcedAt"] == first["retrievedAt"]

        # What the backend receives must be plain JSON.
        json.dumps(output)

    @pytest.mark.asyncio
    async def test_two_source_merge_keeps_both_sources(
        self, python_requirement, inbox, tmp_path
    ):
        output = await run_pipeline(python_requirement, inbox, tmp_path / "cache")
        merged = ranked_by_email(output)["jdoe@example.com"]

        assert merged["provenance"] == [
            {
                "source": "HACKER_NEWS",
                "sourceCandidateId": "41000001",
                "sourceUrl": HN_ITEM,
                "retrievedAt": "2026-10-14T09:00:00.000Z",
                "method": "PUBLIC_PAGE",
                "evidence": HN_EVIDENCE,
            },
            {
                "source": "GITHUB",
                "sourceCandidateId": "jdoe-example",
                "sourceUrl": "https://github.com/jdoe-example",
                "retrievedAt": "2026-10-14T09:00:05.000Z",
                "method": "OFFICIAL_API",
                "evidence": GH_EVIDENCE,
            },
        ]
        assert merged["source"] == "HACKER_NEWS"
        assert merged["sourceUrl"] == HN_ITEM
        assert merged["sourcedAt"] == "2026-10-14T09:00:00.000Z"

        # Identity: a handle as the display fallback, never an invented name.
        assert merged["fullName"] is None
        assert merged["handle"] == "jdoe-example"
        # The GitHub URL comes from the second source's profile page.
        assert merged["github"] == "https://github.com/jdoe-example"
        # Neither an HN item nor a GitHub profile is a LinkedIn URL.
        assert merged["linkedin"] is None
        # Skills from both sources reached the matcher.
        assert {"python", "aws"} <= {s.lower() for s in merged["skills"]}

    @pytest.mark.asyncio
    async def test_inbox_file_provenance(self, python_requirement, inbox, tmp_path):
        output = await run_pipeline(python_requirement, inbox, tmp_path / "cache")
        priya = ranked_by_email(output)["priya@example.org"]

        sha = hashlib.sha256((inbox / "email" / "priya_resume.txt").read_bytes()).hexdigest()
        assert priya["source"] == "EMAIL_INBOX"
        assert priya["sourceCandidateId"] == sha[:16]
        assert priya["sourceUrl"] is None  # a file has no page
        assert priya["sourcedAt"].endswith("Z")
        assert priya["fullName"] == "Priya Example"
        assert priya["handle"] is None
        assert priya["linkedin"] == "https://linkedin.com/in/priya-example"
        assert priya["provenance"] == [
            {
                "source": "EMAIL_INBOX",
                "sourceCandidateId": sha[:16],
                "sourceUrl": None,
                "retrievedAt": priya["sourcedAt"],
                "method": "EMAIL_ATTACHMENT",
                "evidence": "File priya_resume.txt in resume inbox (email/)",
            }
        ]

    @pytest.mark.asyncio
    async def test_linkedin_field_only_ever_holds_a_linkedin_url(
        self, python_requirement, inbox, tmp_path
    ):
        output = await run_pipeline(python_requirement, inbox, tmp_path / "cache")
        sk = ranked_by_email(output)["sk@example.com"]

        assert sk["linkedin"] is None
        assert sk["handle"] == "sk-example"
        assert sk["fullName"] is None
        assert [p["source"] for p in sk["provenance"]] == ["HACKER_NEWS"]

    @pytest.mark.asyncio
    async def test_ranked_candidates_carry_the_location_component(
        self, python_requirement, inbox, tmp_path
    ):
        """locationScore / locationNote sit beside matchScore, which includes them."""
        requirement = python_requirement.model_copy(update={"location": "Austin, TX"})
        output = await run_pipeline(requirement, inbox, tmp_path / "cache")
        ranked = ranked_by_email(output)

        for candidate in output["rankedCandidates"]:
            assert {"matchScore", "locationScore", "locationNote"} <= set(candidate)

        # The HN record supplied the merged candidate's location.
        merged = ranked["jdoe@example.com"]
        assert merged["locationScore"] == 100.0
        assert merged["locationNote"] == (
            "Located in Austin, TX; role is based in Austin, TX."
        )

        # The inbox resume states no location: neutral, and said so.
        priya = ranked["priya@example.org"]
        assert priya["locationScore"] == 50.0
        assert priya["locationNote"] == (
            "Location not stated; role is based in Austin, TX."
        )

        json.dumps(output)


# =============================================================================
# Stage by stage
# =============================================================================


class TestDedupProvenance:
    def test_provenance_carries_method_and_evidence(self):
        [result] = deduplicate([hn_record(), github_record()])

        assert [(p.source, p.method, p.evidence) for p in result.sources] == [
            ("HACKER_NEWS", "PUBLIC_PAGE", HN_EVIDENCE),
            ("GITHUB", "OFFICIAL_API", GH_EVIDENCE),
        ]
        assert result.sources[0].profile_url == HN_ITEM

    def test_identity_metadata_survives_a_merge(self):
        first = hn_record(source_metadata={"method": "PUBLIC_PAGE", "evidence": "x"})
        second = github_record(
            source_metadata={
                "method": "OFFICIAL_API",
                "handle": "jdoe-example",
                "portfolio": "https://jdoe.example.com",
            }
        )
        [result] = deduplicate([first, second])

        metadata = result.candidate.source_metadata
        assert metadata["handle"] == "jdoe-example"
        assert metadata["portfolio"] == "https://jdoe.example.com"
        # The first source's own method is not overwritten by the second's.
        assert metadata["method"] == "PUBLIC_PAGE"

    def test_stated_relocation_answer_survives_a_merge(self):
        """
        An HN "Willing to relocate" answer merged into an earlier provider's
        record used to be dropped, so location fit lost the candidate's own
        answer whenever another source listed them first.
        """
        hn = hn_record(
            source_metadata={
                "method": "PUBLIC_PAGE",
                "evidence": HN_EVIDENCE,
                "handle": "jdoe-example",
                "relocate": "Yes",
                "remote": "Yes",
            }
        )
        [result] = deduplicate([github_record(), hn])

        assert result.candidate.source == "GITHUB"  # the earlier record is the base
        metadata = result.candidate.source_metadata
        assert metadata["relocate"] == "Yes"
        assert metadata["remote"] == "Yes"

        resume = to_resume_schema(result.candidate, sources=result.sources)
        assert resume.willing_to_relocate is True

    def test_base_records_own_relocation_answer_wins(self):
        first = github_record(
            source_metadata={"method": "OFFICIAL_API", "relocate": "No"}
        )
        second = hn_record(
            source_metadata={"method": "PUBLIC_PAGE", "relocate": "Yes"}
        )
        [result] = deduplicate([first, second])

        assert result.candidate.source_metadata["relocate"] == "No"

    def test_different_hn_items_are_different_people(self):
        """
        The HN item id lives in the query string. Dropping it made every HN
        comment the same "profile URL" and merged strangers.
        """
        results = deduplicate([hn_record(), nameless_hn_record()])
        assert len(results) == 2

    def test_same_hn_user_in_two_threads_merges_with_both_provenances(self):
        september = hn_record(
            source_candidate_id="40000001",
            profile_url="https://news.ycombinator.com/item?id=40000001",
            email=None,
        )
        october = hn_record(email=None)
        [result] = deduplicate([october, september])
        assert [p.source_candidate_id for p in result.sources] == [
            "41000001", "40000001",
        ]

    def test_same_handle_on_different_platforms_does_not_merge(self):
        """A username on HN and one on GitHub may belong to different people."""
        results = deduplicate(
            [hn_record(email=None), github_record(email=None)]
        )
        assert len(results) == 2

    def test_provider_without_method_still_has_provenance(self):
        record = hn_record(source_metadata={})
        provenance = CandidateProvenance.from_candidate(record)
        assert provenance.source == "HACKER_NEWS"
        assert provenance.method is None and provenance.evidence is None


class TestResumeProjection:
    def test_all_sources_projected(self):
        [result] = deduplicate([hn_record(), github_record()])
        resume = to_resume_schema(result.candidate, sources=result.sources)

        assert [p["source"] for p in resume.provenance] == ["HACKER_NEWS", "GITHUB"]
        assert resume.handle == "jdoe-example"
        assert resume.github == "https://github.com/jdoe-example"

    def test_single_record_without_sources_gets_its_own_provenance(self):
        resume = to_resume_schema(hn_record())
        assert len(resume.provenance) == 1
        assert resume.provenance[0]["source_candidate_id"] == "41000001"
        assert resume.provenance[0]["method"] == "PUBLIC_PAGE"

    @pytest.mark.parametrize(
        "value, expected",
        [
            ("https://www.linkedin.com/in/jane", "https://www.linkedin.com/in/jane"),
            ("linkedin.com/in/jane", "https://linkedin.com/in/jane"),
            ("https://in.linkedin.com/in/jane", "https://in.linkedin.com/in/jane"),
            ("https://notlinkedin.com/in/jane", None),
            ("https://example.com/linkedin.com/in/jane", None),
            ("https://github.com/jane", None),
            ("https://news.ycombinator.com/item?id=1", None),
            ("not a url", None),
        ],
    )
    def test_linkedin_is_host_checked(self, value, expected):
        record = hn_record(source_metadata={"linkedin": value})
        assert to_resume_schema(record).linkedin == expected

    def test_linkedin_profile_url_still_maps(self):
        record = hn_record(
            source="INTERNAL", profile_url="https://www.linkedin.com/in/jane/",
            source_metadata={},
        )
        assert to_resume_schema(record).linkedin == "https://www.linkedin.com/in/jane/"


# =============================================================================
# Through the HTTP API
# =============================================================================


class TestSourcingJobOutput:
    def test_internal_candidates_report_internal_db_provenance(
        self, client, monkeypatch
    ):
        import time

        from shared.config import Settings

        monkeypatch.setattr(
            Settings, "SOURCING_ENABLED_PROVIDERS", ["internal"], raising=False
        )

        response = client.post(
            "/v1/sourcing-jobs",
            json={
                "requirementId": "req-prov-http",
                "requirement": {
                    "id": "req-prov-http",
                    "title": "Python Developer",
                    "skills": ["Python"],
                },
                "internalCandidates": [
                    {
                        "id": "cand-int-1",
                        "fullName": "Internal Example",
                        "email": "internal@example.com",
                        "skills": ["Python"],
                        "originalSource": "HACKER_NEWS",
                        "sourceUrl": "https://news.ycombinator.com/item?id=1",
                    }
                ],
                "providers": ["internal"],
            },
        )
        assert response.status_code == 202
        job_id = response.json()["jobId"]

        for _ in range(60):
            job = client.get(f"/v1/sourcing-jobs/{job_id}").json()
            if job["status"] in ("SUCCEEDED", "FAILED"):
                break
            time.sleep(0.05)

        assert job["status"] == "SUCCEEDED", job.get("error")
        [candidate] = job["output"]["rankedCandidates"]

        assert candidate["source"] == "INTERNAL"
        assert candidate["sourceCandidateId"] == "cand-int-1"
        # The talent-pool match keeps where the person was first found.
        assert candidate["sourceUrl"] == "https://news.ycombinator.com/item?id=1"
        assert candidate["provenance"][0]["method"] == "INTERNAL_DB"
        assert candidate["provenance"][0]["evidence"] == (
            "Found in your talent pool (originally from Hacker News)"
        )
        assert set(candidate["provenance"][0]) == PROVENANCE_KEYS
