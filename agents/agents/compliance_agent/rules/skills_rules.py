"""
Enterprise Skills Compliance Rule

This module validates whether the candidate satisfies
the mandatory skill requirements defined in the job
description.

Responsibilities
----------------
1. Validate mandatory skills.
2. Measure skill coverage.
3. Detect missing mandatory skills.
4. Produce a standardized RuleResult.
"""

from __future__ import annotations

from shared.schemas import RequirementSchema, ResumeSchema
from shared.skill_normalizer import SkillNormalizer

from .base_rule import BaseRule
from .models import (
    ComplianceIssue,
    RuleCategory,
)


class SkillsRule(BaseRule):
    """
    Enterprise skill compliance validation.
    """

    RULE_NAME = "Skills Rule"
    CATEGORY = RuleCategory.SKILLS

    def evaluate(
        self,
        requirement: RequirementSchema,
        resume: ResumeSchema,
    ):
        """
        Evaluate candidate skill compliance.
        """

        self.log_start()

        required_skills = set(
            SkillNormalizer.normalize_list(
                requirement.mandatory_skills
            )
        )

        candidate_skills = set(
            SkillNormalizer.normalize_list(
                resume.skills
            )
        )

        # No mandatory skills in JD
        if not required_skills:
            self.log_complete(100.0)
            return self.success()

        matched = required_skills & candidate_skills
        missing = required_skills - candidate_skills

        score = (
            len(matched)
            / len(required_skills)
        ) * 100

        # Perfect compliance
        if not missing:
            self.log_complete(100.0)
            return self.success()

        issues: list[ComplianceIssue] = []

        for skill in sorted(missing):
            issues.append(
                self.create_issue(
                    message=f"Mandatory skill missing: {skill}",
                    suggestion=f"Candidate should possess '{skill}'.",
                )
            )

        score = round(score, 2)

        self.log_complete(score)

        return self.partial(
            score=score,
            issues=issues,
        )