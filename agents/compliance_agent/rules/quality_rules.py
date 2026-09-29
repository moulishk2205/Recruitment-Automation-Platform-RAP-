"""
Enterprise Resume Quality Rule

Evaluates the completeness of a candidate's resume.

Responsibilities
----------------
1. Validate mandatory resume information.
2. Detect missing sections.
3. Calculate deterministic resume quality score.
4. Generate recruiter-friendly suggestions.
"""

from __future__ import annotations

from shared.schemas import RequirementSchema, ResumeSchema
from shared.compliance_config import QUALITY_CONFIG

from .base_rule import BaseRule
from .models import RuleCategory, RuleResult, RuleSeverity


class QualityRule(BaseRule):
    """
    Resume quality validation rule.
    """

    RULE_NAME = "Quality Rule"
    CATEGORY = RuleCategory.QUALITY

    def evaluate(
        self,
        requirement: RequirementSchema,
        resume: ResumeSchema,
    ) -> RuleResult:

        self.log_start()

        score = 100.0
        issues = []

        # -------------------------------------------------
        # Contact Information
        # -------------------------------------------------

        if not resume.email:
            score -= QUALITY_CONFIG.missing_contact_penalty

            issues.append(
                self.create_issue(
                    message="Email address is missing.",
                    severity=RuleSeverity.WARNING,
                    suggestion="Include a professional email address.",
                )
            )

        if not resume.phone:
            score -= QUALITY_CONFIG.missing_contact_penalty

            issues.append(
                self.create_issue(
                    message="Phone number is missing.",
                    severity=RuleSeverity.WARNING,
                    suggestion="Include a contact number.",
                )
            )

        # -------------------------------------------------
        # Skills
        # -------------------------------------------------

        if not resume.skills:
            score -= QUALITY_CONFIG.missing_skills_penalty

            issues.append(
                self.create_issue(
                    message="Skills section is missing.",
                    severity=RuleSeverity.WARNING,
                    suggestion="Add technical and soft skills.",
                )
            )

        # -------------------------------------------------
        # Education
        # -------------------------------------------------

        if not resume.education:
            score -= QUALITY_CONFIG.missing_education_penalty

            issues.append(
                self.create_issue(
                    message="Education information is missing.",
                    severity=RuleSeverity.WARNING,
                    suggestion="Include educational qualifications.",
                )
            )

        # -------------------------------------------------
        # Projects
        # -------------------------------------------------

        if not getattr(resume, "projects", None):
            score -= QUALITY_CONFIG.missing_projects_penalty

            issues.append(
                self.create_issue(
                    message="Projects section is missing.",
                    severity=RuleSeverity.INFO,
                    suggestion="Include academic or professional projects.",
                )
            )

        # -------------------------------------------------
        # Certifications
        # -------------------------------------------------

        if not resume.certifications:
            score -= QUALITY_CONFIG.missing_certifications_penalty

            issues.append(
                self.create_issue(
                    message="Certifications section is missing.",
                    severity=RuleSeverity.INFO,
                    suggestion="Include relevant certifications if available.",
                )
            )

        # -------------------------------------------------
        # Final Score
        # -------------------------------------------------

        score = max(0.0, min(score, 100.0))

        self.log_complete(score)

        if issues:
            return self.partial(
                score=score,
                issues=issues,
            )

        return self.success(score=score)