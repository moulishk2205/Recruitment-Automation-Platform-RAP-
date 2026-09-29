"""
Enterprise Compliance Service

Coordinates the compliance evaluation workflow.

Workflow
--------
Requirement
        │
Resume
        │
        ▼
Rule Engine
        │
        ▼
Compliance Report
        │
        ▼
Confidence Engine
        │
        ▼
ComplianceResultSchema
"""

from __future__ import annotations

from shared.schemas import (
    RequirementSchema,
    ResumeSchema,
    ComplianceResultSchema,
)

from .rules.rule_engine import RuleEngine
from .rules.confidence import ConfidenceEngine


class ComplianceService:
    """
    Service responsible for orchestrating
    the compliance evaluation workflow.
    """

    def __init__(self) -> None:

        self.rule_engine = RuleEngine()
        self.confidence_engine = ConfidenceEngine()

    def evaluate(
        self,
        requirement: RequirementSchema,
        resume: ResumeSchema,
    ) -> ComplianceResultSchema:
        """
        Execute complete compliance analysis.

        Returns
        -------
        ComplianceResultSchema
        """

        compliance_report = self.rule_engine.evaluate(
            requirement=requirement,
            resume=resume,
        )

        confidence_report = self.confidence_engine.evaluate(
            compliance_report
        )

        passed = (
            compliance_report.failed_rules == 0
        )

        return ComplianceResultSchema(
            overall_score=compliance_report.overall_score,

            passed_rules=compliance_report.passed_rules,
            failed_rules=compliance_report.failed_rules,
            total_rules=compliance_report.total_rules,

            confidence_score=confidence_report.confidence_score,
            confidence_level=confidence_report.confidence_level,

            total_issues=len(compliance_report.issues),

            summary=compliance_report.summary,

            passed=passed,
        )