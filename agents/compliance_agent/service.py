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
Final Result
"""

from __future__ import annotations

from shared.schemas import RequirementSchema, ResumeSchema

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
    ) -> dict:
        """
        Execute complete compliance analysis.

        Returns
        -------
        dict
            {
                "compliance": ComplianceReport,
                "confidence": ConfidenceReport,
            }
        """

        compliance_report = self.rule_engine.evaluate(
            requirement=requirement,
            resume=resume,
        )

        confidence_report = self.confidence_engine.evaluate(
            compliance_report
        )

        return {
            "compliance": compliance_report,
            "confidence": confidence_report,
        }