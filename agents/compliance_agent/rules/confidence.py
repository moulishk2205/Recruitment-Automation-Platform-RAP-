"""
Enterprise Compliance Confidence Engine

Calculates the confidence level of the compliance evaluation
based on rule execution results.
"""

from __future__ import annotations

from shared.compliance_config import CONFIDENCE_CONFIG

from .models import (
    ComplianceReport,
    ConfidenceReport,
)


class ConfidenceEngine:
    """
    Calculates confidence for compliance results.
    """

    def evaluate(
        self,
        report: ComplianceReport,
    ) -> ConfidenceReport:
        """
        Generate confidence metrics from a ComplianceReport.
        """

        score = report.overall_score

        if score >= CONFIDENCE_CONFIG.high_threshold:
            level = "HIGH"

        elif score >= CONFIDENCE_CONFIG.medium_threshold:
            level = "MEDIUM"

        else:
            level = "LOW"

        total_rules = (
            report.passed_rules +
            report.failed_rules
        )

        completion = (
            (report.passed_rules / total_rules) * 100
            if total_rules
            else 0.0
        )

        return ConfidenceReport(
            confidence_score=round(score, 2),
            confidence_level=level,
            completion_percentage=round(completion, 2),
            total_issues=len(report.issues),
        )