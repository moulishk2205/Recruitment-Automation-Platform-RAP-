"""
Enterprise Compliance Agent

Public entry point for the Compliance Agent.

Workflow
--------
RequirementSchema
        │
ResumeSchema
        │
        ▼
ComplianceParser
        │
        ▼
ComplianceService
        │
        ▼
Compliance Report
+
Confidence Report
"""

from __future__ import annotations

from shared.schemas import RequirementSchema, ResumeSchema

from .parser import ComplianceParser
from .service import ComplianceService


class ComplianceAgent:
    """
    Public interface for the Compliance Agent.
    """

    def __init__(self) -> None:
        self.parser = ComplianceParser()
        self.service = ComplianceService()

    def evaluate(
        self,
        requirement: RequirementSchema,
        resume: ResumeSchema,
    ) -> dict:
        """
        Execute a complete compliance evaluation.

        Parameters
        ----------
        requirement : RequirementSchema
            Parsed job requirement.

        resume : ResumeSchema
            Parsed candidate resume.

        Returns
        -------
        dict
            {
                "compliance": ComplianceReport,
                "confidence": ConfidenceReport,
            }
        """

        requirement, resume = self.parser.parse(
            requirement=requirement,
            resume=resume,
        )

        return self.service.evaluate(
            requirement=requirement,
            resume=resume,
        )