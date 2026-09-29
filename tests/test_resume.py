"""
End-to-End Test for Resume Extraction Agent.
"""

from agents.resume_agent.service import ResumeService


def main():

    resume_text = """
John David

Senior Python Backend Developer

Email: john.david@gmail.com
Phone: +91 9876543210

Location: Chennai

Experience:
4.5 Years

Current Company:
Tech Solutions Pvt Ltd

Current Designation:
Senior Backend Developer

Skills:
Python
FastAPI
PostgreSQL
Docker
AWS
Redis
Git
Linux

Education:
B.E Computer Science

Certifications:
AWS Certified Cloud Practitioner

Projects:
Recruitment Automation Platform
Inventory Management System

Languages:
English
Tamil

GitHub:
https://github.com/johndavid

LinkedIn:
https://linkedin.com/in/johndavid
"""

    service = ResumeService()

    resume = service.extract_resume(resume_text)

    print("\n========== EXTRACTED RESUME ==========\n")

    print(resume.model_dump_json(indent=4))


if __name__ == "__main__":
    main()