"""
Backend <-> AI contract tests.

These are the tests that actually protect the integration. They assert the wire
format the RAP backend depends on:

* the exact eight paths its HTTP client POSTs to;
* camelCase JSON keys matching its TypeScript interfaces;
* a ``meta`` block on every successful response;
* ``x-request-id`` correlation propagation;
* bearer-token enforcement;
* and — most importantly — that identifier-only requests produce an honest
  ``CONTEXT_REQUIRED`` error instead of a fabricated result.

If one of these fails, the backend integration is broken even when every unit
test passes.
"""

from __future__ import annotations

import pytest

# The exact paths from RAP_Backend/packages/integrations/src/ai/http-ai-service.client.ts
BACKEND_PATHS = [
    "/v1/parse-requirement",
    "/v1/parse-resume",
    "/v1/match-candidates",
    "/v1/enrich-candidate",
    "/v1/boolean-search",
    "/v1/compliance-risk",
    "/v1/communication-draft",
    "/v1/analytics-insight",
]


class TestRoutesExist:
    def test_every_backend_path_is_served(self, client):
        """Each of the eight paths must exist (i.e. not 404)."""
        served = {
            route.path for route in client.app.routes if hasattr(route, "path")
        }
        missing = [path for path in BACKEND_PATHS if path not in served]
        assert not missing, f"Backend expects paths the service does not serve: {missing}"

    def test_health_needs_no_auth(self, authed_client):
        """Probes must work without a token even when auth is enabled."""
        response = authed_client.get("/health")
        assert response.status_code == 200
        body = response.json()
        assert body["status"] == "ok"
        assert body["authEnabled"] is True

    def test_health_never_leaks_the_key(self, authed_client):
        """Health reports configuration state, never configuration values."""
        assert "test-secret" not in authed_client.get("/health").text


class TestAuthentication:
    def test_missing_token_is_rejected(self, authed_client):
        response = authed_client.post(
            "/v1/analytics-insight", json={"payload": {}}
        )
        assert response.status_code == 401
        assert response.json()["code"] == "UNAUTHORIZED"

    def test_wrong_token_is_rejected(self, authed_client):
        response = authed_client.post(
            "/v1/analytics-insight",
            json={"payload": {}},
            headers={"Authorization": "Bearer wrong-token"},
        )
        assert response.status_code == 401

    def test_correct_token_is_accepted(self, authed_client):
        response = authed_client.post(
            "/v1/analytics-insight",
            json={"payload": {}},
            headers={"Authorization": "Bearer test-secret"},
        )
        assert response.status_code == 200

    def test_malformed_header_is_rejected(self, authed_client):
        """A raw token without the Bearer scheme must not authenticate."""
        response = authed_client.post(
            "/v1/analytics-insight",
            json={"payload": {}},
            headers={"Authorization": "test-secret"},
        )
        assert response.status_code == 401


class TestCorrelationId:
    def test_incoming_id_is_echoed(self, client):
        """The backend's x-request-id must survive the round trip."""
        response = client.post(
            "/v1/analytics-insight",
            json={"payload": {}},
            headers={"x-request-id": "trace-abc-123"},
        )
        assert response.headers["x-request-id"] == "trace-abc-123"
        assert response.json()["meta"]["correlationId"] == "trace-abc-123"

    def test_id_is_generated_when_absent(self, client):
        response = client.post("/v1/analytics-insight", json={"payload": {}})
        assert response.headers.get("x-request-id")


class TestContextRequired:
    """
    Identifier-only requests must fail honestly.

    This is the single most important behaviour in the service. The AI layer has
    no database; returning a plausible score computed from nothing would be
    undetectable downstream and would put fabricated numbers in front of
    recruiters making decisions about real people.
    """

    def test_match_candidates_without_context(self, client):
        response = client.post(
            "/v1/match-candidates",
            json={"requirementId": "req-1", "candidateIds": ["c1", "c2"]},
        )
        assert response.status_code == 422
        body = response.json()
        assert body["code"] == "CONTEXT_REQUIRED"
        assert "requirement" in body["details"]["missingContext"]

    def test_boolean_search_without_context(self, client):
        response = client.post("/v1/boolean-search", json={"requirementId": "req-1"})
        assert response.status_code == 422
        assert response.json()["code"] == "CONTEXT_REQUIRED"

    def test_compliance_risk_without_context(self, client):
        response = client.post(
            "/v1/compliance-risk",
            json={"candidateId": "c1", "requirementId": "r1"},
        )
        assert response.status_code == 422
        assert response.json()["code"] == "CONTEXT_REQUIRED"

    def test_parse_resume_without_text(self, client):
        """documentRef alone is not resolvable — it is backend storage."""
        response = client.post(
            "/v1/parse-resume", json={"documentRef": "s3://bucket/cv.pdf"}
        )
        assert response.status_code == 422
        body = response.json()
        assert body["code"] == "CONTEXT_REQUIRED"
        assert body["details"]["missingContext"] == "rawText"

    def test_error_body_has_no_stack_trace(self, client):
        response = client.post("/v1/boolean-search", json={"requirementId": "x"})
        text = response.text.lower()
        assert "traceback" not in text
        assert ".py" not in text


class TestBooleanSearch:
    def test_returns_query_with_meta(self, client, requirement_context):
        response = client.post(
            "/v1/boolean-search",
            json={
                "requirementId": "req-1",
                "requirement": requirement_context.model_dump(by_alias=True),
            },
        )
        assert response.status_code == 200
        body = response.json()

        assert "Java" in body["query"]
        assert "AND" in body["query"]
        # Provenance is mandatory on every result.
        for field in ("model", "version", "generatedAt"):
            assert field in body["meta"]
        assert body["meta"]["model"] == "deterministic"

    def test_is_deterministic(self, client, requirement_context):
        """Identical input must produce a byte-identical query."""
        payload = {
            "requirementId": "req-1",
            "requirement": requirement_context.model_dump(by_alias=True),
        }
        first = client.post("/v1/boolean-search", json=payload).json()["query"]
        second = client.post("/v1/boolean-search", json=payload).json()["query"]
        assert first == second


class TestMatchCandidates:
    def test_scores_and_sorts_candidates(
        self, client, requirement_context, candidate_contexts
    ):
        response = client.post(
            "/v1/match-candidates",
            json={
                "requirementId": "req-1",
                "candidateIds": ["cand-strong", "cand-weak"],
                "requirement": requirement_context.model_dump(by_alias=True),
                "candidates": [c.model_dump(by_alias=True) for c in candidate_contexts],
            },
        )
        assert response.status_code == 200
        matches = response.json()["matches"]

        assert len(matches) == 2
        # Sorted by descending score, and the better candidate must win.
        assert matches[0]["candidateId"] == "cand-strong"
        assert matches[0]["score"] > matches[1]["score"]
        # Backend constrains score to 0-100.
        assert all(0 <= m["score"] <= 100 for m in matches)
        assert matches[0]["rationale"]

    def test_is_deterministic(self, client, requirement_context, candidate_contexts):
        payload = {
            "requirementId": "req-1",
            "candidateIds": ["cand-strong", "cand-weak"],
            "requirement": requirement_context.model_dump(by_alias=True),
            "candidates": [c.model_dump(by_alias=True) for c in candidate_contexts],
        }
        first = client.post("/v1/match-candidates", json=payload).json()["matches"]
        second = client.post("/v1/match-candidates", json=payload).json()["matches"]
        assert [m["score"] for m in first] == [m["score"] for m in second]


class TestComplianceRisk:
    def test_returns_advisory_risk(self, client, requirement_context):
        response = client.post(
            "/v1/compliance-risk",
            json={
                "candidateId": "cand-1",
                "requirementId": "req-1",
                "requirement": requirement_context.model_dump(by_alias=True),
                "candidate": {
                    "id": "cand-1",
                    "fullName": "Test Person",
                    "skills": ["Java"],
                    "totalExperienceYears": 1,
                },
            },
        )
        assert response.status_code == 200
        body = response.json()
        assert 0 <= body["riskScore"] <= 100
        assert isinstance(body["factors"], list) and body["factors"]

    def test_unknown_work_authorization_is_flagged_not_assumed(
        self, client, requirement_context
    ):
        """
        An unknown visa status must be surfaced, never assumed either way.

        Assuming eligibility risks an unlawful submission; assuming
        ineligibility unfairly excludes someone over a missing field.
        """
        response = client.post(
            "/v1/compliance-risk",
            json={
                "candidateId": "c1",
                "requirementId": "r1",
                "requirement": requirement_context.model_dump(by_alias=True),
                "candidate": {"id": "c1", "skills": ["Java"]},
            },
        )
        factors = " ".join(response.json()["factors"]).lower()
        assert "work authorization is unknown" in factors


class TestCommunicationDraft:
    def test_email_draft_has_subject_and_body(self, client):
        response = client.post(
            "/v1/communication-draft",
            json={
                "channel": "EMAIL",
                "context": {
                    "candidateName": "Alex",
                    "jobTitle": "Java Developer",
                    "company": "Acme",
                },
            },
        )
        assert response.status_code == 200
        body = response.json()
        assert body["subject"]
        assert "Alex" in body["body"]
        assert "Java Developer" in body["body"]

    def test_sms_has_no_subject_and_is_short(self, client):
        response = client.post(
            "/v1/communication-draft",
            json={"channel": "SMS", "context": {"candidateName": "Alex"}},
        )
        body = response.json()
        assert body.get("subject") is None
        assert len(body["body"]) <= 320

    def test_unsupported_channel_is_rejected(self, client):
        response = client.post(
            "/v1/communication-draft",
            json={"channel": "CARRIER_PIGEON", "context": {}},
        )
        assert response.status_code == 422

    def test_missing_context_uses_neutral_placeholders(self, client):
        """Absent fields must not become invented specifics."""
        response = client.post(
            "/v1/communication-draft", json={"channel": "EMAIL", "context": {}}
        )
        body = response.json()["body"]
        assert "there" in body  # neutral greeting
        assert "the role" in body  # neutral role reference


class TestAnalyticsInsight:
    def test_empty_payload_reports_insufficient_data(self, client):
        """Never fabricate a statistic from nothing."""
        response = client.post("/v1/analytics-insight", json={"payload": {}})
        assert response.status_code == 200
        insights = response.json()["insights"]
        assert insights == ["Insufficient data to generate insights."]

    def test_funnel_produces_real_numbers(self, client):
        response = client.post(
            "/v1/analytics-insight",
            json={
                "payload": {
                    "sourced": 1200,
                    "shortlisted": 80,
                    "interviewed": 10,
                    "placed": 2,
                }
            },
        )
        insights = " ".join(response.json()["insights"])
        assert "1200 sourced" in insights
        # 80/1200 = 6.7%
        assert "6.7%" in insights
        assert "bottleneck" in insights.lower()

    def test_small_base_suppresses_misleading_rates(self, client):
        """A percentage off a base of 2 is noise; it must not be reported."""
        response = client.post(
            "/v1/analytics-insight", json={"payload": {"sourced": 2, "placed": 1}}
        )
        insights = " ".join(response.json()["insights"])
        assert "50.0%" not in insights


class TestValidation:
    def test_empty_raw_text_is_rejected(self, client):
        response = client.post(
            "/v1/parse-requirement", json={"rawText": "   "}
        )
        assert response.status_code == 422

    def test_unknown_field_is_rejected(self, client):
        """Contract drift must fail loudly rather than be silently ignored."""
        response = client.post(
            "/v1/analytics-insight",
            json={"payload": {}, "unexpectedField": "surprise"},
        )
        assert response.status_code == 422
