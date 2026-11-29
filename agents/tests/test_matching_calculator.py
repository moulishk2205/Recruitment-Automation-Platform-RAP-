"""
Integration tests for the Enterprise Matching Calculator.
"""

from agents.matching_agent.calculator import MatchingCalculator
from shared.schemas import RequirementSchema, ResumeSchema


def create_requirement():
    return RequirementSchema(
        job_title="Python Developer",
        department="Engineering",
        experience_min=3,
        experience_max=6,
        employment_type="Full-Time",
        work_mode="Hybrid",
        location="Chennai",
        mandatory_skills=[
            "Python",
            "Django",
            "SQL",
        ],
        preferred_skills=[
            "AWS",
        ],
        soft_skills=[
            "Communication",
        ],
        education=[
            "B.E CSE",
        ],
        certifications=[
            "AWS Certified Developer",
        ],
        responsibilities=[],
        languages=["English"],
        salary_min=None,
        salary_max=None,
        currency=None,
        notice_period=None,
    )


def create_resume():
    return ResumeSchema(
        full_name="John Doe",
        email="john@example.com",
        phone="9876543210",
        location="Chennai",
        total_experience=4,
        current_company="ABC Technologies",
        current_designation="Software Engineer",
        skills=[
            "Python3",
            "Django",
            "SQL",
        ],
        education=[
            "Bachelor of Engineering Computer Science",
        ],
        certifications=[
            "AWS Certified Developer",
        ],
        projects=[],
        languages=["English"],
        github=None,
        linkedin=None,
        portfolio=None,
    )


def test_perfect_match():
    calculator = MatchingCalculator()

    result = calculator.calculate(
        create_requirement(),
        create_resume(),
    )

    assert result["overall_score"] == 100.0
    assert result["skills_score"] == 100.0
    assert result["experience_score"] == 100.0
    assert result["education_score"] == 100.0
    assert result["certification_score"] == 100.0
    # Candidate and hybrid role are both in Chennai.
    assert result["location_score"] == 100.0

    assert result["mandatory_skills_met"] is True
    assert result["recommendation"] == "Strong Hire"


def test_missing_skill():
    requirement = create_requirement()
    resume = create_resume()

    resume.skills.remove("SQL")

    calculator = MatchingCalculator()

    result = calculator.calculate(
        requirement,
        resume,
    )

    assert result["mandatory_skills_met"] is False
    assert "sql" in result["missing_skills"]
    assert result["recommendation"] == "Reject"


def test_low_experience():
    requirement = create_requirement()
    resume = create_resume()

    resume.total_experience = 1

    calculator = MatchingCalculator()

    result = calculator.calculate(
        requirement,
        resume,
    )

    assert result["experience_score"] < 100.0


def test_education_mapping():
    requirement = create_requirement()
    resume = create_resume()

    calculator = MatchingCalculator()

    result = calculator.calculate(
        requirement,
        resume,
    )

    assert result["education_score"] == 100.0


def test_certification_match():
    requirement = create_requirement()
    resume = create_resume()

    calculator = MatchingCalculator()

    result = calculator.calculate(
        requirement,
        resume,
    )

    assert result["certification_score"] == 100.0