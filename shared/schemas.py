"""
Shared Pydantic schemas used across the Recruitment Automation Platform.
"""

from typing import List, Optional

from pydantic import BaseModel, Field


# ==========================================================
# Requirement Agent Schema
# ==========================================================

class RequirementSchema(BaseModel):
    job_title: Optional[str] = None
    department: Optional[str] = None

    experience_min: Optional[float] = None
    experience_max: Optional[float] = None

    employment_type: Optional[str] = None
    work_mode: Optional[str] = None
    location: Optional[str] = None

    mandatory_skills: List[str] = Field(default_factory=list)
    preferred_skills: List[str] = Field(default_factory=list)
    soft_skills: List[str] = Field(default_factory=list)

    education: List[str] = Field(default_factory=list)
    certifications: List[str] = Field(default_factory=list)

    responsibilities: List[str] = Field(default_factory=list)

    languages: List[str] = Field(default_factory=list)

    salary_min: Optional[float] = None
    salary_max: Optional[float] = None
    currency: Optional[str] = None

    notice_period: Optional[str] = None


# ==========================================================
# Resume Agent Schema
# ==========================================================

class ResumeSchema(BaseModel):
    full_name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None

    location: Optional[str] = None

    total_experience: Optional[float] = None

    current_company: Optional[str] = None
    current_designation: Optional[str] = None

    skills: List[str] = Field(default_factory=list)

    education: List[str] = Field(default_factory=list)

    certifications: List[str] = Field(default_factory=list)

    projects: List[str] = Field(default_factory=list)

    languages: List[str] = Field(default_factory=list)

    github: Optional[str] = None
    linkedin: Optional[str] = None
    portfolio: Optional[str] = None


# ==========================================================
# Matching Agent Schema
# ==========================================================

class MatchResultSchema(BaseModel):
    overall_score: float

    skills_score: float
    experience_score: float
    education_score: float
    certification_score: float

    matched_skills: List[str] = Field(default_factory=list)
    missing_skills: List[str] = Field(default_factory=list)
    extra_skills: List[str] = Field(default_factory=list)

    mandatory_skills_met: bool

    recommendation: str

    summary: str