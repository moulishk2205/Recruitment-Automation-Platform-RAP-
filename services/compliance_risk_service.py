"""
Advisory compliance risk.

**This is not the compliance gate.** The authoritative engine is
``evaluateCompliance()`` in
``RAP_Backend/services/compliance/src/domain/compliance-engine.ts``: it
implements business rules 1-12, is unit-tested, and blocks submission on
failure. The backend's own contract fixes this boundary — ``riskScore`` is
documented there as advisory, with "the deterministic engine remains
authoritative".

What this service adds is a *screening* signal computed from the AI layer's own
deterministic rule engine, surfaced to a recruiter as risk factors before a
submission is attempted. It never gates anything.

The score is rules-based, not generated, for the same reason matching is: a
compliance judgement about a real person must be reproducible and explainable.
"""

from __future__ import annotations

from typing import List, Optional

from api.contracts import EvaluateComplianceRiskResult
from core.enums import normalize_tax_term, normalize_work_authorization
from core.meta import DETERMINISTIC, build_meta
from shared.logger import get_logger
from shared.notice_period import parse_notice_period_days
from shared.schemas import RequirementSchema, ResumeSchema

logger = get_logger(__name__)


class ComplianceRiskService:
    """Advisory compliance risk scoring."""

    def __init__(self, compliance_service: Optional[object] = None) -> None:
        if compliance_service is None:
            from agents.compliance_agent.service import ComplianceService

            compliance_service = ComplianceService()
        self.compliance = compliance_service

    def evaluate(
        self,
        requirement: RequirementSchema,
        candidate: ResumeSchema,
    ) -> EvaluateComplianceRiskResult:
        """
        Produce an advisory risk score (0 = no risk, 100 = maximum risk).

        Inverted from the compliance *score* so the number reads the way its
        name does: a compliant candidate scores 100 for compliance and 0 for
        risk.
        """
        report = self.compliance.evaluate(requirement, candidate)

        risk_score = round(max(0.0, 100.0 - float(report.overall_score)), 2)

        factors: List[str] = []

        # The rule engine's own findings are the primary evidence.
        if report.summary:
            factors.append(report.summary)

        # US IT staffing checks the generic rule engine does not cover.
        factors.extend(self._work_authorization_factors(requirement, candidate))
        factors.extend(self._tax_term_factors(requirement, candidate))
        factors.extend(self._notice_period_factors(requirement, candidate))

        if report.failed_rules:
            factors.append(
                f"{report.failed_rules} of {report.total_rules} compliance "
                f"rules did not pass."
            )

        # Absence of evidence is stated, not silently rendered as "no risk".
        if not factors:
            factors.append("No advisory compliance risk factors identified.")

        logger.info(
            "compliance risk evaluated",
            extra={
                "risk_score": risk_score,
                "factor_count": len(factors),
                "failed_rules": report.failed_rules,
            },
        )

        return EvaluateComplianceRiskResult(
            risk_score=risk_score,
            factors=factors,
            meta=build_meta(DETERMINISTIC),
        )

    # ------------------------------------------------------------------
    # US IT staffing checks
    # ------------------------------------------------------------------

    @staticmethod
    def _work_authorization_factors(
        requirement: RequirementSchema, candidate: ResumeSchema
    ) -> List[str]:
        allowed = requirement.work_authorizations or []
        if not allowed:
            return []

        candidate_auth = normalize_work_authorization(candidate.work_authorization)

        if candidate_auth is None:
            # Unknown is flagged, never assumed either way. Assuming eligibility
            # risks an unlawful submission; assuming ineligibility unfairly
            # excludes someone over a missing field.
            return [
                "Candidate work authorization is unknown; the requirement "
                f"permits only {', '.join(allowed)}. Confirm before submission."
            ]

        if candidate_auth.value not in allowed:
            return [
                f"Candidate work authorization ({candidate_auth.value}) is not "
                f"among those permitted ({', '.join(allowed)})."
            ]
        return []

    @staticmethod
    def _tax_term_factors(
        requirement: RequirementSchema, candidate: ResumeSchema
    ) -> List[str]:
        allowed = requirement.tax_terms or []
        if not allowed:
            return []

        candidate_term = normalize_tax_term(candidate.tax_term)

        if candidate_term is None:
            return [
                "Candidate tax term is unknown; the requirement permits only "
                f"{', '.join(allowed)}."
            ]

        if candidate_term.value not in allowed:
            return [
                f"Candidate tax term ({candidate_term.value}) is not among "
                f"those permitted ({', '.join(allowed)})."
            ]
        return []

    @staticmethod
    def _notice_period_factors(
        requirement: RequirementSchema, candidate: ResumeSchema
    ) -> List[str]:
        required = parse_notice_period_days(requirement.notice_period)
        available = parse_notice_period_days(candidate.notice_period)

        if required is None or available is None:
            return []
        if available > required:
            return [
                f"Candidate notice period ({available} days) exceeds the "
                f"requirement ({required} days)."
            ]
        return []
