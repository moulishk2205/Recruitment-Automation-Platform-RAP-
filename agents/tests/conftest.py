"""
Shared test fixtures.

The whole suite runs **without a Gemini credential and without network access**
(charter §27). Anything that would reach an LLM is served by ``FakeLLM``, which
returns scripted responses.
"""

from __future__ import annotations

import json
from typing import Any, Dict, List, Optional

import pytest
from fastapi.testclient import TestClient

from api.app import create_app
from api.contracts import CandidateContext, RequirementContext
from shared.schemas import RequirementSchema, ResumeSchema


class FakeLLM:
    """
    Stand-in for ``LLMService``.

    Records every prompt it is given, so tests can assert on what was asked as
    well as what came back.
    """

    def __init__(self, responses: Optional[List[str]] = None) -> None:
        self.responses = list(responses or [])
        self.prompts: List[str] = []
        self.calls = 0

    def generate(
        self,
        prompt: str,
        *,
        operation: str = "generate",
        timeout_seconds: int = None,
        max_retries: int = None,
    ) -> str:
        # Accepts the same per-call overrides as the real service, so a caller
        # tightening its timeout budget cannot silently break under test.
        self.calls += 1
        self.prompts.append(prompt)
        self.last_timeout = timeout_seconds
        self.last_max_retries = max_retries
        if not self.responses:
            raise RuntimeError("FakeLLM has no scripted response remaining.")
        return self.responses.pop(0)


class FailingLLM:
    """An LLM that always fails, for testing degradation paths."""

    def __init__(self, exc: Optional[Exception] = None) -> None:
        from shared.exceptions import LLMError

        self.exc = exc or LLMError("simulated failure")

    def generate(
        self,
        prompt: str,
        *,
        operation: str = "generate",
        timeout_seconds: int = None,
        max_retries: int = None,
    ) -> str:
        raise self.exc


# -----------------------------------------------------------------------------
# Global LLM isolation
# -----------------------------------------------------------------------------


@pytest.fixture(autouse=True)
def _no_live_llm(monkeypatch, request):
    """
    Guarantee no test reaches a real LLM.

    Autouse and unconditional. A developer with a populated ``.env`` would
    otherwise silently run the suite against the live Gemini API — slow, billed,
    non-deterministic, and network-dependent. Charter §27 requires the standard
    suite to run without a credential, so the credential is removed for every
    test.

    Opt in per-test with ``@pytest.mark.live_llm`` and ``RAP_LIVE_LLM_TESTS=1``.
    """
    from shared.config import Settings

    if request.node.get_closest_marker("live_llm"):
        if not Settings.LIVE_LLM_TESTS:
            pytest.skip("Live LLM test; set RAP_LIVE_LLM_TESTS=1 to run.")
        return

    monkeypatch.setattr(Settings, "GOOGLE_API_KEY", None, raising=False)


@pytest.fixture(autouse=True)
def _offline_sourcing(monkeypatch):
    """
    Keep the suite off the network.

    The default providers now include Hacker News and GitHub, which make live
    requests. Tests that need a provider set enable it explicitly.
    """
    from shared.config import Settings

    monkeypatch.setattr(Settings, "SOURCING_ENABLED_PROVIDERS", ["internal"], raising=False)

    # The client is cached; clear it so no stale authenticated client survives.
    from shared.llm import reset_client_cache

    reset_client_cache()
    yield
    reset_client_cache()


# -----------------------------------------------------------------------------
# App / client
# -----------------------------------------------------------------------------


@pytest.fixture()
def client(monkeypatch) -> TestClient:
    """A TestClient with inbound auth disabled (exercised separately)."""
    from shared.config import Settings

    monkeypatch.setattr(Settings, "AI_SERVICE_API_KEY", "", raising=False)
    return TestClient(create_app())


@pytest.fixture()
def authed_client(monkeypatch) -> TestClient:
    """A TestClient with inbound auth ENABLED, for security tests."""
    from shared.config import Settings

    monkeypatch.setattr(Settings, "AI_SERVICE_API_KEY", "test-secret", raising=False)
    return TestClient(create_app())


# -----------------------------------------------------------------------------
# Domain fixtures — a realistic US IT staffing requirement
# -----------------------------------------------------------------------------


@pytest.fixture()
def java_requirement() -> RequirementSchema:
    return RequirementSchema(
        job_title="Java Developer",
        location="Chennai",
        experience_min=3,
        experience_max=6,
        mandatory_skills=["Java", "Spring Boot", "Microservices"],
        preferred_skills=["AWS", "Kubernetes"],
        education=["B.E"],
        notice_period="30 Days",
        work_authorizations=["US_CITIZEN", "GREEN_CARD"],
        tax_terms=["W2"],
    )


@pytest.fixture()
def strong_candidate() -> ResumeSchema:
    return ResumeSchema(
        full_name="Strong Candidate",
        email="strong@example.com",
        phone="+1 555 0100",
        location="Chennai",
        total_experience=5,
        skills=["Java", "Spring Boot", "Microservices", "AWS"],
        education=["B.E Computer Science"],
        certifications=["AWS Certified Developer"],
        notice_period="15 Days",
        work_authorization="US_CITIZEN",
        tax_term="W2",
    )


@pytest.fixture()
def weak_candidate() -> ResumeSchema:
    return ResumeSchema(
        full_name="Weak Candidate",
        email="weak@example.com",
        phone="+1 555 0101",
        location="Chennai",
        total_experience=1,
        skills=["Python"],
        education=["B.Sc"],
        notice_period="90 Days",
    )


@pytest.fixture()
def requirement_context() -> RequirementContext:
    """Inline requirement context as the backend would send it."""
    return RequirementContext(
        id="req-1",
        title="Java Developer",
        location="Chennai",
        min_experience_years=3,
        skills=["Java", "Spring Boot", "Microservices"],
        work_authorizations_allowed=["US_CITIZEN", "GREEN_CARD"],
        tax_terms_allowed=["W2"],
        description="We need a Java developer with Spring Boot experience.",
    )


@pytest.fixture()
def candidate_contexts() -> List[CandidateContext]:
    return [
        CandidateContext(
            id="cand-strong",
            full_name="Strong Candidate",
            location="Chennai",
            total_experience_years=5,
            skills=["Java", "Spring Boot", "Microservices", "AWS"],
            education=["B.E Computer Science"],
        ),
        CandidateContext(
            id="cand-weak",
            full_name="Weak Candidate",
            location="Chennai",
            total_experience_years=1,
            skills=["Python"],
            education=["B.Sc"],
        ),
    ]


# -----------------------------------------------------------------------------
# LLM payload helpers
# -----------------------------------------------------------------------------


@pytest.fixture()
def requirement_llm_json() -> str:
    """A well-formed requirement-extraction response."""
    return json.dumps(
        {
            "job_title": "Java Developer",
            "department": "Engineering",
            "experience_min": 3,
            "experience_max": 6,
            "employment_type": "W2",
            "work_mode": "Hybrid",
            "location": "Chennai",
            "mandatory_skills": ["Java", "Spring Boot", "Microservices"],
            "preferred_skills": ["AWS"],
            "soft_skills": [],
            "education": ["B.E"],
            "certifications": [],
            "responsibilities": ["Build APIs"],
            "languages": [],
            "salary_min": None,
            "salary_max": None,
            "currency": None,
            "notice_period": "30 Days",
            "work_authorizations": ["US_CITIZEN", "GREEN_CARD"],
            "tax_terms": ["W2"],
        }
    )


@pytest.fixture()
def resume_llm_json() -> str:
    """A well-formed resume-extraction response."""
    return json.dumps(
        {
            "full_name": "Strong Candidate",
            "email": "strong@example.com",
            "phone": "+1 555 0100",
            "location": "Chennai",
            "total_experience": 5,
            "current_company": "ABC Corp",
            "current_designation": "Senior Java Developer",
            "skills": ["Java", "Spring Boot"],
            "education": ["B.E Computer Science"],
            "certifications": [],
            "projects": [],
            "languages": [],
        }
    )


def make_requirement_service(response: str):
    """Build a RequirementParsingService backed by a scripted LLM."""
    from agents.requirement_agent.service import RequirementService
    from services.requirement_service import RequirementParsingService

    service = RequirementService.__new__(RequirementService)
    from agents.requirement_agent.agent import RequirementAgent
    from agents.requirement_agent.parser import RequirementParser

    agent = RequirementAgent.__new__(RequirementAgent)
    agent.llm = FakeLLM([response])
    from shared.logger import get_logger

    agent.logger = get_logger("test.requirement")

    service.agent = agent
    service.parser = RequirementParser()
    return RequirementParsingService(agent_service=service)


def make_resume_service(response: str):
    """Build a ResumeParsingService backed by a scripted LLM."""
    from agents.resume_agent.agent import ResumeAgent
    from agents.resume_agent.parser import ResumeParser
    from agents.resume_agent.service import ResumeService
    from services.resume_service import ResumeParsingService
    from shared.logger import get_logger

    service = ResumeService.__new__(ResumeService)
    agent = ResumeAgent.__new__(ResumeAgent)
    agent.llm = FakeLLM([response])
    agent.logger = get_logger("test.resume")

    service.agent = agent
    service.parser = ResumeParser()
    return ResumeParsingService(agent_service=service)
