"""
End-to-end recruitment workflow.

Exercises the full chain the way the RAP backend drives it, using the realistic
requirement from the charter (§35):

    Java Developer / 3-6 years / Chennai / Java, Spring Boot, Microservices
    30-day notice / 5 openings

Flow under test::

    Job description
        -> parse-requirement      (LLM, faked)
        -> boolean-search         (deterministic)
        -> resume parsing         (LLM, faked)
        -> compliance             (deterministic)
        -> matching               (deterministic)
        -> ranking                (deterministic)
        -> recruiter-ready result

No network and no credential: the two LLM stages are served by scripted fakes,
everything else is genuinely computed.
"""

from __future__ import annotations

import json

from agents.compliance_agent.service import ComplianceService
from agents.matching_agent.calculator import MatchingCalculator
from agents.ranking_agent.service import RankingService
from core.boolean_search import build_boolean_query
from core.mapping import requirement_to_parse_result
from shared.schemas import MatchResultSchema, ResumeSchema
from tests.conftest import make_requirement_service, make_resume_service

JOB_DESCRIPTION = """
Java Developer - 5 openings

Location: Chennai (Hybrid)
Experience: 3-6 years
Employment: W2 only

Mandatory Skills:
- Java
- Spring Boot
- Microservices

Preferred:
- AWS
- Kubernetes

Education: B.E / B.Tech
Notice Period: 30 Days
Work Authorization: US Citizen or Green Card only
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

# Three candidates spanning the decision space: a clear hire, a partial match,
# and a clear reject.
CANDIDATE_RESUMES = [
    (
        "cand-1",
        {
            "full_name": "Priya Senior",
            "email": "priya@example.com",
            "phone": "+1 555 0001",
            "location": "Chennai",
            "total_experience": 5,
            "current_company": "TechCorp",
            "current_designation": "Senior Java Developer",
            "skills": ["Java", "Spring Boot", "Microservices", "AWS"],
            "education": ["B.E Computer Science"],
            "certifications": ["AWS Certified Developer"],
            "notice_period": "15 Days",
        },
    ),
    (
        "cand-2",
        {
            "full_name": "Arun Partial",
            "email": "arun@example.com",
            "phone": "+1 555 0002",
            "location": "Chennai",
            "total_experience": 4,
            "skills": ["Java", "Spring Boot"],
            "education": ["B.E Information Technology"],
            "notice_period": "60 Days",
        },
    ),
    (
        "cand-3",
        {
            "full_name": "Meera Mismatch",
            "email": "meera@example.com",
            "phone": "+1 555 0003",
            "location": "Mumbai",
            "total_experience": 1,
            "skills": ["Python", "Django"],
            "education": ["B.Sc Mathematics"],
            "notice_period": "90 Days",
        },
    ),
]


class TestFullWorkflow:
    def test_recruitment_workflow_completes(self):
        """Every stage runs and produces a recruiter-ready ranking."""

        # -- Stage 1: requirement extraction -----------------------------
        requirement = make_requirement_service(REQUIREMENT_JSON).parse(JOB_DESCRIPTION)

        assert requirement.job_title == "Java Developer"
        assert len(requirement.mandatory_skills) == 3
        # Free-text visa phrasing normalised to backend enum values.
        assert requirement.work_authorizations == ["US_CITIZEN", "GREEN_CARD"]
        assert requirement.tax_terms == ["W2"]

        # -- Stage 2: search strategy ------------------------------------
        query = build_boolean_query(requirement)
        assert "Java" in query and '"Spring Boot"' in query
        assert " AND " in query

        # -- Stage 3: resume parsing -------------------------------------
        resumes = []
        for _, payload in CANDIDATE_RESUMES:
            parsed = make_resume_service(json.dumps(payload)).parse(
                "resume text long enough to pass the minimum length check"
            )
            resumes.append(parsed)

        assert len(resumes) == 3
        assert resumes[0].full_name == "Priya Senior"

        # -- Stage 4: compliance -----------------------------------------
        compliance_service = ComplianceService()
        compliance = [compliance_service.evaluate(requirement, r) for r in resumes]

        assert len(compliance) == 3
        assert all(0 <= c.overall_score <= 100 for c in compliance)

        # -- Stage 5: matching -------------------------------------------
        calculator = MatchingCalculator()
        matches = [
            MatchResultSchema(
                summary="deterministic", **calculator.calculate(requirement, r)
            )
            for r in resumes
        ]

        assert matches[0].overall_score > matches[2].overall_score

        # -- Stage 6: ranking --------------------------------------------
        ranking = RankingService().rank_candidates(
            resumes=resumes,
            compliance_results=compliance,
            matching_results=matches,
        )

        assert ranking.total_candidates == 3
        ranked = ranking.ranked_candidates
        assert [c.rank for c in ranked] == [1, 2, 3]

        # The strongest candidate must rank first, the weakest last.
        assert ranked[0].resume.full_name == "Priya Senior"
        assert ranked[-1].resume.full_name == "Meera Mismatch"

        # Scores must decrease monotonically down the ranking.
        scores = [c.score.final_score for c in ranked]
        assert scores == sorted(scores, reverse=True)

    def test_workflow_is_reproducible(self):
        """
        The same inputs must produce the same ranking.

        Reproducibility is what makes a shortlist defensible when a candidate
        asks why they were not selected.
        """

        def run():
            requirement = make_requirement_service(REQUIREMENT_JSON).parse(
                JOB_DESCRIPTION
            )
            resumes = [
                make_resume_service(json.dumps(p)).parse(
                    "resume text long enough to pass the minimum length check"
                )
                for _, p in CANDIDATE_RESUMES
            ]
            compliance_service = ComplianceService()
            calculator = MatchingCalculator()
            compliance = [
                compliance_service.evaluate(requirement, r) for r in resumes
            ]
            matches = [
                MatchResultSchema(
                    summary="d", **calculator.calculate(requirement, r)
                )
                for r in resumes
            ]
            ranking = RankingService().rank_candidates(
                resumes=resumes,
                compliance_results=compliance,
                matching_results=matches,
            )
            return [
                (c.resume.full_name, c.score.final_score)
                for c in ranking.ranked_candidates
            ]

        assert run() == run()

    def test_no_protected_attributes_influence_ranking(self):
        """
        Ranking must ignore protected characteristics.

        Two candidates identical on every job-relevant axis must score
        identically, regardless of name — a proxy for gender and ethnicity.
        """
        requirement = make_requirement_service(REQUIREMENT_JSON).parse(JOB_DESCRIPTION)
        calculator = MatchingCalculator()

        shared = dict(
            email="x@example.com",
            phone="1",
            location="Chennai",
            total_experience=5,
            skills=["Java", "Spring Boot", "Microservices"],
            education=["B.E Computer Science"],
            notice_period="30 Days",
        )

        a = ResumeSchema(full_name="Aarav Kumar", **shared)
        b = ResumeSchema(full_name="Fatima Rahman", **shared)

        assert (
            calculator.calculate(requirement, a)["overall_score"]
            == calculator.calculate(requirement, b)["overall_score"]
        )


class TestBackendProjection:
    def test_parsed_requirement_matches_backend_contract(self):
        """The result must carry exactly the fields the backend deserialises."""
        requirement = make_requirement_service(REQUIREMENT_JSON).parse(JOB_DESCRIPTION)
        result = requirement_to_parse_result(requirement)

        payload = result.model_dump(by_alias=True)

        # camelCase keys, matching the TypeScript interface.
        for key in ("title", "skills", "minExperienceYears", "meta"):
            assert key in payload

        assert payload["title"] == "Java Developer"
        assert payload["minExperienceYears"] == 3
        assert payload["workAuthorizations"] == ["US_CITIZEN", "GREEN_CARD"]

        for key in ("model", "version", "generatedAt"):
            assert key in payload["meta"]

    def test_parsed_requirement_carries_form_prefill_fields(self):
        """The optional fields the recruiter's JD form pre-fills from."""
        requirement = make_requirement_service(REQUIREMENT_JSON).parse(JOB_DESCRIPTION)
        payload = requirement_to_parse_result(requirement).model_dump(by_alias=True)

        assert payload["maxExperienceYears"] == 6
        assert payload["location"] == "Chennai"
        assert payload["workMode"] == "Hybrid"
        assert payload["employmentType"] == "W2"
        assert payload["mandatorySkills"] == ["Java", "Spring Boot", "Microservices"]
        assert payload["preferredSkills"] == ["AWS", "Kubernetes"]
        assert payload["education"] == ["B.E"]
        # Not stated in the JD: null, never a guessed number.
        assert payload["salaryMin"] is None and payload["salaryMax"] is None
