"""
Enterprise Base Rule

Abstract base class for every Compliance Rule.

Responsibilities
----------------
1. Define the standard rule interface.
2. Standardize rule execution.
3. Provide helper methods for issue creation.
4. Provide standardized logging.
5. Eliminate duplicated code across rules.
"""

from __future__ import annotations

import logging
from abc import ABC, abstractmethod
from typing import List, ClassVar

from shared.schemas import RequirementSchema, ResumeSchema

from .models import (
    ComplianceIssue,
    RuleCategory,
    RuleResult,
    RuleSeverity,
)


class BaseRule(ABC):
    """
    Base class for all compliance validation rules.
    """

    RULE_NAME: ClassVar[str]
    CATEGORY: ClassVar[RuleCategory]

    def __init__(self) -> None:
        self.logger = logging.getLogger(self.__class__.__name__)

    # =====================================================
    # Properties
    # =====================================================

    @property
    def rule_name(self) -> str:
        return self.RULE_NAME

    @property
    def category(self) -> RuleCategory:
        return self.CATEGORY

    # =====================================================
    # Abstract API
    # =====================================================

    @abstractmethod
    def evaluate(
        self,
        requirement: RequirementSchema,
        resume: ResumeSchema,
    ) -> RuleResult:
        """
        Execute rule validation.
        """
        raise NotImplementedError

    # =====================================================
    # Logging Helpers
    # =====================================================

    def log_start(self) -> None:
        self.logger.info("Running %s.", self.rule_name)

    def log_complete(self, score: float) -> None:
        self.logger.info(
            "%s completed successfully. Score = %.2f",
            self.rule_name,
            score,
        )

    # =====================================================
    # Issue Factory
    # =====================================================

    def create_issue(
        self,
        message: str,
        severity: RuleSeverity = RuleSeverity.ERROR,
        suggestion: str | None = None,
    ) -> ComplianceIssue:
        """
        Create a standardized compliance issue.
        """

        return ComplianceIssue(
            rule_name=self.rule_name,
            category=self.category,
            severity=severity,
            message=message,
            suggestion=suggestion,
        )

    # =====================================================
    # Result Builders
    # =====================================================

    def success(
        self,
        score: float = 100.0,
    ) -> RuleResult:
        return RuleResult(
            rule_name=self.rule_name,
            category=self.category,
            passed=True,
            score=score,
            issues=[],
        )

    def failure(
        self,
        message: str,
        severity: RuleSeverity = RuleSeverity.ERROR,
        suggestion: str | None = None,
        score: float = 0.0,
    ) -> RuleResult:
        return RuleResult(
            rule_name=self.rule_name,
            category=self.category,
            passed=False,
            score=score,
            issues=[
                self.create_issue(
                    message=message,
                    severity=severity,
                    suggestion=suggestion,
                )
            ],
        )

    def partial(
        self,
        score: float,
        issues: List[ComplianceIssue],
    ) -> RuleResult:
        return RuleResult(
            rule_name=self.rule_name,
            category=self.category,
            passed=score >= 50,
            score=score,
            issues=issues,
        )

    # =====================================================
    # Utility Helpers
    # =====================================================

    @staticmethod
    def is_empty(value: str | None) -> bool:
        return value is None or not value.strip()

    @staticmethod
    def normalize_text(value: str | None) -> str:
        if value is None:
            return ""
        return value.strip().lower()