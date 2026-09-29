"""
Enterprise Compliance Rule Engine

Coordinates the execution of all compliance rules and
produces a unified ComplianceReport.
"""

from __future__ import annotations

from typing import List, Optional

from shared.schemas import RequirementSchema, ResumeSchema

from .base_rule import BaseRule
from .education_rules import EducationRule
from .experience_rules import ExperienceRule
from .location_rules import LocationRule
from .notice_period_rules import NoticePeriodRule
from .quality_rules import QualityRule
from .salary_rules import SalaryRule
from .skills_rules import SkillsRule

from .models import (
    ComplianceIssue,
    ComplianceReport,
    RuleResult,
)


class RuleEngine:
    """
    Executes all compliance rules in sequence.
    """

    def __init__(
        self,
        rules: Optional[List[BaseRule]] = None,
    ) -> None:

        self.rules = rules or [
            SkillsRule(),
            ExperienceRule(),
            EducationRule(),
            SalaryRule(),
            NoticePeriodRule(),
            LocationRule(),
            QualityRule(),
        ]

    def evaluate(
        self,
        requirement: RequirementSchema,
        resume: ResumeSchema,
    ) -> ComplianceReport:
        """
        Execute every compliance rule and generate
        a consolidated compliance report.
        """

        results: List[RuleResult] = []
        issues: List[ComplianceIssue] = []

        total_score = 0.0

        for rule in self.rules:

            result = rule.evaluate(
                requirement=requirement,
                resume=resume,
            )

            results.append(result)

            total_score += result.score

            if result.issues:
                issues.extend(result.issues)

        overall_score = (
            total_score / len(self.rules)
            if self.rules
            else 0.0
        )

        passed_rules = sum(
            1
            for result in results
            if result.passed
        )

        failed_rules = len(results) - passed_rules

        total_rules = len(self.rules)

        return ComplianceReport(
            overall_score=round(overall_score, 2),
            passed_rules=passed_rules,
            failed_rules=failed_rules,
            total_rules=total_rules,
            issues=issues,
            rule_results=results,
            summary="",
        )

    def add_rule(
        self,
        rule: BaseRule,
    ) -> None:
        """
        Register an additional compliance rule.
        """

        self.rules.append(rule)

    def remove_rule(
        self,
        rule_type: type,
    ) -> None:
        """
        Remove a rule by its class.
        """

        self.rules = [
            rule
            for rule in self.rules
            if not isinstance(rule, rule_type)
        ]

    def get_rules(self) -> List[BaseRule]:
        """
        Return registered rules.
        """

        return list(self.rules)