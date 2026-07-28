from agents.requirement_agent.service import RequirementService


def main():

    job_description = """
We are looking for a Senior Python Backend Developer.

Location: Chennai

Employment Type: Full-Time

Experience Required: 3-5 years

Mandatory Skills:
- Python
- FastAPI
- PostgreSQL
- Docker

Preferred Skills:
- AWS
- Redis

Education:
- B.E/B.Tech in Computer Science

Responsibilities:
- Develop REST APIs
- Optimize database performance
- Deploy cloud applications

Salary:
8-12 LPA

Notice Period:
30 Days
"""

    service = RequirementService()

    requirement = service.extract_requirement(job_description)

    print("\n========== EXTRACTED REQUIREMENT ==========\n")

    print(requirement.model_dump_json(indent=4))


if __name__ == "__main__":
    main()