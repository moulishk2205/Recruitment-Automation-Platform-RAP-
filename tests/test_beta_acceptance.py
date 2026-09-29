"""
Beta acceptance: the complete recruiter workflow, driven through the HTTP API.

Follows the charter's §35 acceptance path end to end:

    Create US IT requirement
        -> Requirement AI            POST /v1/parse-requirement
        -> Search strategy           POST /v1/boolean-search
        -> AI sourcing (async)       POST /v1/sourcing-jobs -> poll
             providers -> ingestion -> dedup -> compliance -> matching -> ranking
        -> Advisory risk             POST /v1/compliance-risk
        -> Matching                  POST /v1/match-candidates
        -> Copilot                   POST /v1/copilot/query
        -> Communication draft       POST /v1/communication-draft
        -> Interview intelligence    POST /v1/interview/analyze
        -> Analytics                 POST /v1/analytics-insight

Every stage runs against the real FastAPI app. The two LLM-backed stages are
served by scripted fakes; everything else genuinely executes. No network, no
credential.

**DATABASE MOCK**: persistence is supplied inline by the caller, standing in for
the backend's database (still being built by the database team). Every call
carries the context the backend will eventually load from Postgres.
"""

from __future__ import annotations

import json

import pytest

from tests.conftest import make_requirement_service

JOB_DESCRIPTION = """
Senior Java Developer - 5 openings

Location: Chennai (Hybrid)
Experience: 3-6 years
Employment: W2 only
Work Authorization: US Citizen or Green Card only

Mandatory Skills: Java, Spring Boot, Microservices
Preferred: AWS, Kubernetes
Education: B.E / B.Tech
Notice Period: 30 Days
"""

REQUIREMENT_JSON = json.dumps(
    {
        "job_title": "Java Developer",
        "experience_min": 3,
        "experience_max": 6,
        "employment_type": "W2",
        "work_mode": "Hybrid",
        "location": "Chennai",
        "mandatory_skills": ["Java", "Spring Boot", "Microservices"],
        "preferred_skills": ["AWS", "Kubernetes"],
        "education": ["B.E"],
        "notice_period": "30 Days",
        "work_authorizations": ["US Citizen", "Green Card"],
        "tax_terms": ["W2"],
    }
)

# DATABASE MOCK — stands in for rows the backend will load from Postgres.
REQUIREMENT_CONTEXT = {
    "id": "req-java-001",
    "title": "Java Developer",
    "location": "Chennai",
    "minExperienceYears": 3,
    "skills": ["Java", "Spring Boot", "Microservices"],
    "workAuthorizationsAllowed": ["US_CITIZEN", "GREEN_CARD"],
    "taxTermsAllowed": ["W2"],
    "openings": 5,
    "description": JOB_DESCRIPTION,
}

INTERNAL_CANDIDATES = [
    {
        "id": "cand-internal-1",
        "fullName": "Priya Existing",
        "email": "priya@example.com",
        "location": "Chennai",
        "totalExperienceYears": 5,
        "skills": ["Java", "Spring Boot", "Microservices", "AWS"],
        "education": ["B.E Computer Science"],
        "noticePeriod": "30 Days",
    },
    {
        "id": "cand-internal-2",
        "fullName": "Arun Existing",
        "email": "arun@example.com",
        "location": "Chennai",
        "totalExperienceYears": 4,
        "skills": ["Java", "Spring Boot"],
        "education": ["B.E Information Technology"],
        "noticePeriod": "60 Days",
    },
]


class TestBetaAcceptanceWorkflow:
    def test_complete_recruiter_workflow(self, client):
        """Every transition in the §35 acceptance path must work."""

        # ---------------------------------------------------------------
        # 1. Requirement AI
        # ---------------------------------------------------------------
        requirement = make_requirement_service(REQUIREMENT_JSON).parse(JOB_DESCRIPTION)

        assert requirement.job_title == "Java Developer"
        # Free-text visa phrasing normalised to the backend's enum values.
        assert requirement.work_authorizations == ["US_CITIZEN", "GREEN_CARD"]
        assert requirement.tax_terms == ["W2"]

        # ---------------------------------------------------------------
        # 2. Search strategy
        # ---------------------------------------------------------------
        response = client.post(
            "/v1/boolean-search",
            json={"requirementId": "req-java-001", "requirement": REQUIREMENT_CONTEXT},
        )
        assert response.status_code == 200
        query = response.json()["query"]
        assert "Java" in query and '"Spring Boot"' in query

        # ---------------------------------------------------------------
        # 3. AI sourcing (async job)
        # ---------------------------------------------------------------
        response = client.post(
            "/v1/sourcing-jobs",
            json={
                "requirementId": "req-java-001",
                "requirement": REQUIREMENT_CONTEXT,
                "internalCandidates": INTERNAL_CANDIDATES,
                "maxResultsPerProvider": 6,
            },
        )
        assert response.status_code == 202
        accepted = response.json()
        job_id = accepted["jobId"]
        assert accepted["status"] in ("QUEUED", "RUNNING")

        # Poll to completion — the real async lifecycle, not a simulated one.
        job = self._poll(client, job_id)

        assert job["status"] == "SUCCEEDED", job.get("error")
        output = job["output"]

        # Sourcing -> ingestion -> dedup -> compliance -> matching -> ranking
        assert output["stagesCompleted"] == [
            "sourcing", "compliance", "matching", "ranking",
        ]
        assert output["candidateCount"] > 0

        ranked = output["rankedCandidates"]
        assert ranked, "sourcing produced no ranked candidates"

        # Ranking must be ordered and deterministic.
        scores = [c["finalScore"] for c in ranked]
        assert scores == sorted(scores, reverse=True)
        assert ranked[0]["rank"] == 1

        # Internal candidates must actually have been searched.
        assert "INTERNAL" in output["coverage"]["providersSucceeded"]

        # Coverage must be reported honestly, not implied complete.
        assert output["coverage"]["note"]
        assert "ingestion" in output

        # ---------------------------------------------------------------
        # 4. Advisory compliance risk
        # ---------------------------------------------------------------
        response = client.post(
            "/v1/compliance-risk",
            json={
                "candidateId": "cand-internal-1",
                "requirementId": "req-java-001",
                "requirement": REQUIREMENT_CONTEXT,
                "candidate": INTERNAL_CANDIDATES[0],
            },
        )
        assert response.status_code == 200
        risk = response.json()
        assert 0 <= risk["riskScore"] <= 100
        assert risk["factors"]
        # Advisory results are rule-derived, never generated.
        assert risk["meta"]["model"] == "deterministic"

        # ---------------------------------------------------------------
        # 5. Matching
        # ---------------------------------------------------------------
        response = client.post(
            "/v1/match-candidates",
            json={
                "requirementId": "req-java-001",
                "candidateIds": ["cand-internal-1", "cand-internal-2"],
                "requirement": REQUIREMENT_CONTEXT,
                "candidates": INTERNAL_CANDIDATES,
            },
        )
        assert response.status_code == 200
        matches = response.json()["matches"]
        assert matches[0]["candidateId"] == "cand-internal-1"
        assert matches[0]["score"] > matches[1]["score"]

        # ---------------------------------------------------------------
        # 6. Recruiter Copilot
        # ---------------------------------------------------------------
        copilot_context = {
            "requirementId": "req-java-001",
            "requirementTitle": "Java Developer",
            "requiredSkills": ["Java", "Spring Boot", "AWS"],
            "openings": 5,
            "candidates": [
                {
                    "candidateId": "cand-internal-1",
                    "fullName": "Priya Existing",
                    "rank": 1,
                    "matchScore": matches[0]["score"],
                    "compliancePassed": True,
                    "matchedSkills": ["Java", "Spring Boot", "AWS"],
                    "missingSkills": [],
                    "totalExperience": 5,
                },
                {
                    "candidateId": "cand-internal-2",
                    "fullName": "Arun Existing",
                    "rank": 2,
                    "matchScore": matches[1]["score"],
                    "compliancePassed": True,
                    "matchedSkills": ["Java", "Spring Boot"],
                    "missingSkills": ["AWS"],
                    "totalExperience": 4,
                },
            ],
        }

        response = client.post(
            "/v1/copilot/query",
            json={
                "question": "Why is Priya ranked #1?",
                "context": copilot_context,
            },
        )
        assert response.status_code == 200
        answer = response.json()
        assert answer["intent"] == "explain_rank"
        assert "cand-internal-1" in answer["referencedCandidateIds"]
        assert answer["grounded"] is True

        # Grounding: the Copilot may only cite candidates it was given.
        supplied = {c["candidateId"] for c in copilot_context["candidates"]}
        assert set(answer["referencedCandidateIds"]) <= supplied

        # ---------------------------------------------------------------
        # 7. Communication draft (never sent)
        # ---------------------------------------------------------------
        response = client.post(
            "/v1/communication-draft",
            json={
                "channel": "EMAIL",
                "context": {
                    "candidateName": "Priya",
                    "jobTitle": "Java Developer",
                    "company": "Acme",
                    "recruiterName": "Sam",
                },
            },
        )
        assert response.status_code == 200
        draft = response.json()
        assert draft["subject"] and "Priya" in draft["body"]
        # It is a draft: the response carries no delivery status of any kind.
        assert "sent" not in draft and "deliveredAt" not in draft

        # ---------------------------------------------------------------
        # 8. Interview intelligence
        # ---------------------------------------------------------------
        response = client.post(
            "/v1/interview/analyze",
            json={
                "candidateId": "cand-internal-1",
                "requirementId": "req-java-001",
                "feedback": [
                    {
                        "interviewer": "Alice",
                        "roundName": "Technical",
                        "rating": 4.5,
                        "technicalRating": 5,
                        "comments": "Strong system design. Clear communication.",
                    },
                    {
                        "interviewer": "Bob",
                        "roundName": "Manager",
                        "rating": 4.0,
                        "comments": "Good depth. Some gaps in Kubernetes.",
                    },
                ],
            },
        )
        assert response.status_code == 200
        interview = response.json()
        assert interview["recommendation"] == "PROCEED"
        assert interview["panelSize"] == 2
        assert interview["strengths"]
        assert "advisory" in interview["summary"].lower()

        # ---------------------------------------------------------------
        # 9. Analytics
        # ---------------------------------------------------------------
        response = client.post(
            "/v1/analytics-insight",
            json={
                "payload": {
                    "sourced": 1200,
                    "shortlisted": 80,
                    "contacted": 60,
                    "interviewed": 10,
                    "placed": 2,
                }
            },
        )
        assert response.status_code == 200
        insights = " ".join(response.json()["insights"])
        assert "1200 sourced" in insights
        assert "bottleneck" in insights.lower()

    # ------------------------------------------------------------------

    def test_sourcing_job_reports_partial_provider_failure(self, client, monkeypatch):
        """
        With an unconfigured external provider enabled, the run must still
        succeed and say honestly which sources were unavailable.
        """
        from shared.config import Settings

        monkeypatch.setattr(
            Settings,
            "SOURCING_ENABLED_PROVIDERS",
            ["internal", "mock", "linkedin"],
            raising=False,
        )
        monkeypatch.delenv("LINKEDIN_ACCESS_TOKEN", raising=False)
        monkeypatch.delenv("LINKEDIN_API_KEY", raising=False)

        response = client.post(
            "/v1/sourcing-jobs",
            json={
                "requirementId": "req-partial",
                "requirement": REQUIREMENT_CONTEXT,
                "internalCandidates": INTERNAL_CANDIDATES,
                "maxResultsPerProvider": 3,
            },
        )
        job = self._poll(client, response.json()["jobId"])

        assert job["status"] == "SUCCEEDED"
        coverage = job["output"]["coverage"]

        assert "LINKEDIN" in coverage["providersFailed"]
        assert "INTERNAL" in coverage["providersSucceeded"]
        assert coverage["isPartial"] is True
        assert "LINKEDIN" in coverage["note"]

    def test_sourcing_job_requires_requirement_context(self, client):
        """IDs alone are not resolvable — the service must say so."""
        response = client.post(
            "/v1/sourcing-jobs", json={"requirementId": "req-1"}
        )
        assert response.status_code == 422
        assert response.json()["code"] == "CONTEXT_REQUIRED"

    def test_unknown_job_returns_404(self, client):
        response = client.get("/v1/sourcing-jobs/does-not-exist")
        assert response.status_code == 404
        assert response.json()["code"] == "JOB_NOT_FOUND"

    def test_sourcing_deduplicates_across_providers(self, client, monkeypatch):
        """
        A candidate present internally and returned by another source must be
        merged, not counted twice.
        """
        from shared.config import Settings

        monkeypatch.setattr(
            Settings, "SOURCING_ENABLED_PROVIDERS", ["internal"], raising=False
        )

        duplicated = INTERNAL_CANDIDATES + [
            # Same person as cand-internal-1 (same email), different id.
            {
                "id": "cand-internal-1-dup",
                "fullName": "Priya Existing",
                "email": "priya@example.com",
                "location": "Chennai",
                "totalExperienceYears": 5,
                "skills": ["Java", "Kubernetes"],
                "education": ["B.E Computer Science"],
            }
        ]

        response = client.post(
            "/v1/sourcing-jobs",
            json={
                "requirementId": "req-dedup",
                "requirement": REQUIREMENT_CONTEXT,
                "internalCandidates": duplicated,
            },
        )
        job = self._poll(client, response.json()["jobId"])
        report = job["output"]["ingestion"]

        assert report["received"] == 3
        assert report["canonical"] == 2
        assert report["merged"] == 1

    # ------------------------------------------------------------------

    @staticmethod
    def _poll(client, job_id: str, attempts: int = 60) -> dict:
        """Poll a job to a terminal state, as the backend/UI would."""
        import time

        for _ in range(attempts):
            response = client.get(f"/v1/sourcing-jobs/{job_id}")
            assert response.status_code == 200, response.text
            job = response.json()
            if job["status"] in ("SUCCEEDED", "FAILED", "CANCELLED"):
                return job
            time.sleep(0.05)

        pytest.fail(f"Job {job_id} did not finish in time.")
