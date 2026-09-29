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

    # ---- US IT staffing compliance fields ----------------------------------
    # RAP is a US IT staffing platform: work authorization (visa category) and
    # tax term are first-class screening criteria, governed by the backend's
    # business rules 2, 11 and 12, and are part of the backend's Requirement
    # entity (workAuthorizationsAllowed / taxTermsAllowed).
    #
    # Values use the backend's exact enum strings — see core/enums.py.
    work_authorizations: List[str] = Field(default_factory=list)
    tax_terms: List[str] = Field(default_factory=list)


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

    current_salary: Optional[float] = None
    expected_salary: Optional[float] = None
    salary_currency: Optional[str] = None
    notice_period: Optional[str] = None

    skills: List[str] = Field(default_factory=list)

    education: List[str] = Field(default_factory=list)

    certifications: List[str] = Field(default_factory=list)

    projects: List[str] = Field(default_factory=list)

    languages: List[str] = Field(default_factory=list)

    github: Optional[str] = None
    linkedin: Optional[str] = None
    portfolio: Optional[str] = None

    # ---- US IT staffing compliance fields ----------------------------------
    # The candidate-side counterparts of the requirement's allowed lists.
    # A candidate has ONE work authorization and ONE preferred tax term, versus
    # the requirement's list of permitted values.
    work_authorization: Optional[str] = None
    tax_term: Optional[str] = None


# ==========================================================
# Compliance Agent Schema
# ==========================================================

class ComplianceResultSchema(BaseModel):
    overall_score: float

    passed_rules: int
    failed_rules: int
    total_rules: int

    confidence_score: float
    confidence_level: str

    total_issues: int

    summary: str

    passed: bool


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