"""
End-to-End Test for the Matching Agent.
"""

from agents.matching_agent.service import MatchingService
from shared.schemas import RequirementSchema, ResumeSchema


def main():

    requirement = RequirementSchema(
        job_title="Senior Python Backend Developer",
        experience_min=3,
        experience_max=5,
        mandatory_skills=[
            "Python",
            "FastAPI",
            "Docker",
            "AWS"
        ],
        preferred_skills=[
            "Redis"
        ],
        education=[
            "B.E Computer Science"
        ],
        certifications=[
            "AWS Certified Cloud Practitioner"
        ]
    )

    resume = ResumeSchema(
        full_name="John David",
        total_experience=4.5,
        skills=[
            "Python",
            "FastAPI",
            "Docker",
            "Redis",
            "Linux"
        ],
        education=[
            "B.E Computer Science"
        ],
        certifications=[
            "AWS Certified Cloud Practitioner"
        ]
    )

    service = MatchingService()

    result = service.match(
        requirement,
        resume
    )

    print("\n========== MATCH RESULT ==========\n")

    print(result.model_dump_json(indent=4))


if __name__ == "__main__":
    main()