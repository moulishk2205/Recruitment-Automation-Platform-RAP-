"""
Enterprise Compliance Rule Models

This module defines the internal data models used by the
Compliance Agent Rule Engine.

These models are intentionally kept independent from
shared.schemas because they are only used internally by
the Compliance Agent.

Responsibilities
----------------
1. Represent rule execution results.
2. Represent detected compliance issues.
3. Aggregate complete compliance reports.
4. Provide standardized severity levels.
5. Provide standardized rule categories.
"""

from __future__ import annotations

from enum import Enum
from typing import List, Optional

from pydantic import BaseModel, Field


# ==========================================================
# Rule Severity
# ==========================================================

class RuleSeverity(str, Enum):
    """
    Severity assigned to a compliance issue.
    """

    INFO = "Info"
    WARNING = "Warning"
    ERROR = "Error"
    CRITICAL = "Critical"


# ==========================================================
# Rule Category
# ==========================================================

class RuleCategory(str, Enum):
    """
    Category of compliance validation.
    """

    SKILLS = "Skills"
    EXPERIENCE = "Experience"
    EDUCATION = "Education"
    SALARY = "Salary"
    NOTICE_PERIOD = "Notice Period"
    LOCATION = "Location"
    QUALITY = "Quality"


# ==========================================================
# Compliance Issue
# ==========================================================

class ComplianceIssue(BaseModel):
    """
    Represents a single compliance issue detected
    during validation.
    """

    rule_name: str

    category: RuleCategory

    severity: RuleSeverity

    message: str

    suggestion: Optional[str] = None


# ==========================================================
# Rule Result
# ==========================================================

class RuleResult(BaseModel):
    """
    Standard output produced by every rule.

    Every rule in the Compliance Agent returns
    exactly one RuleResult instance.
    """

    rule_name: str

    category: RuleCategory

    passed: bool

    score: float = Field(
        ge=0.0,
        le=100.0,
    )

    issues: List[ComplianceIssue] = Field(
        default_factory=list
    )


# ==========================================================
# Compliance Report
# ==========================================================

class ComplianceReport(BaseModel):
    """
    Aggregated compliance report generated after
    executing every validation rule.
    """

    overall_score: float = Field(
        ge=0.0,
        le=100.0,
    )

    passed_rules: int

    failed_rules: int

    total_rules: int

    issues: List[ComplianceIssue] = Field(
        default_factory=list
    )

    rule_results: List[RuleResult] = Field(
        default_factory=list
    )

    summary: str = ""


# ==========================================================
# Confidence Report
# ==========================================================

class ConfidenceReport(BaseModel):
    """
    Represents confidence metrics for the
    compliance evaluation.

    `completion_percentage` and `total_issues` are the evidence behind the
    confidence figure — a recruiter asking "how sure is this?" needs to see how
    many rules actually passed, not just a number. The ConfidenceEngine has
    always produced them; they were previously absent from this model, so every
    construction raised ValidationError and no compliance evaluation could
    complete.
    """

    confidence_score: float = Field(
        ge=0.0,
        le=100.0,
    )

    confidence_level: str

    explanation: str = ""

    completion_percentage: float = Field(
        default=0.0,
        ge=0.0,
        le=100.0,
    )

    total_issues: int = 0