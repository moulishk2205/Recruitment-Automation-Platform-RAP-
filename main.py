"""
Recruitment Automation Platform

Application Entry Point
"""

from orchestrator.pipeline import RecruitmentPipeline


def main() -> None:
    """
    Execute the complete Recruitment Automation Pipeline.
    """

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

    resumes = [
        """
John Doe

Email: john.doe@gmail.com
Phone: +91 9876543210

Location: Chennai

Experience:
4 Years

Current Company:
ABC Technologies

Current Designation:
Python Backend Developer

Skills:
- Python
- FastAPI
- PostgreSQL
- Docker
- AWS
- Redis

Education:
B.E Computer Science

Certifications:
AWS Certified Developer

Projects:
Hospital Management System
E-Commerce API

Languages:
English
Tamil

GitHub:
https://github.com/johndoe

LinkedIn:
https://linkedin.com/in/johndoe
"""
    ]

    pipeline = RecruitmentPipeline()

    result = pipeline.run(
        job_description=job_description,
        resume_texts=resumes,
    )

    print("\n")
    print("=" * 80)
    print("RECRUITMENT AUTOMATION PLATFORM")
    print("=" * 80)

    print(result.model_dump_json(indent=4))


if __name__ == "__main__":
    main()