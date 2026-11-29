"""
Enterprise Matching Calculator

This module performs deterministic candidate-job matching
without relying on any Large Language Model (LLM).

Responsibilities
----------------
1. Normalize candidate and job data.
2. Calculate individual scores.
3. Compute overall weighted score.
4. Generate deterministic hiring recommendation.
"""

from __future__ import annotations

import logging
from typing import Dict, List, Set

from shared.schemas import RequirementSchema, ResumeSchema

from shared.matching_config import (
    SCORE_WEIGHTS,
    RECOMMENDATION_THRESHOLDS,
)

from shared.skill_normalizer import SkillNormalizer
from shared.education_mapper import EducationMapper

from agents.matching_agent.location import (
    LocationFit,
    calculate_location_fit,
)


logger = logging.getLogger(__name__)


class MatchingCalculator:
    """
    Enterprise deterministic matching engine.

    This class intentionally contains NO AI logic.

    AI is only used later for explanation generation.
    """

    def calculate(
        self,
        requirement: RequirementSchema,
        resume: ResumeSchema,
    ) -> Dict:
        """
        Calculate complete candidate-job matching result.

        Parameters
        ----------
        requirement:
            Parsed job requirement.

        resume:
            Parsed resume.

        Returns
        -------
        Dict
            Complete deterministic matching result.
        """

        logger.info("Starting deterministic matching calculation.")

        skill_result = self._calculate_skill_score(
            requirement,
            resume,
        )

        experience_score = self._calculate_experience_score(
            requirement,
            resume,
        )

        education_score = self._calculate_education_score(
            requirement,
            resume,
        )

        certification_score = self._calculate_certification_score(
            requirement,
            resume,
        )

        location_fit = self._calculate_location_fit(
            requirement,
            resume,
        )

        location_score = location_fit.score * 100

        overall_score = (
            skill_result["score"] * SCORE_WEIGHTS.skills
            + experience_score * SCORE_WEIGHTS.experience
            + education_score * SCORE_WEIGHTS.education
            + certification_score * SCORE_WEIGHTS.certifications
            + location_score * SCORE_WEIGHTS.location
        )

        recommendation = self._get_recommendation(
            overall_score,
            skill_result["mandatory_met"],
        )

        logger.info(
            "Matching completed successfully. Overall Score = %.2f",
            overall_score,
        )

        return {
            "overall_score": round(overall_score, 2),
            "skills_score": round(skill_result["score"], 2),
            "experience_score": round(experience_score, 2),
            "education_score": round(education_score, 2),
            "certification_score": round(certification_score, 2),
            "location_score": round(location_score, 2),
            "location_note": location_fit.note,
            "matched_skills": skill_result["matched"],
            "missing_skills": skill_result["missing"],
            "extra_skills": skill_result["extra"],
            "mandatory_skills_met": skill_result["mandatory_met"],
            "recommendation": recommendation,
        }

    # =====================================================
    # Skill Matching
    # =====================================================

    def _calculate_skill_score(
        self,
        requirement: RequirementSchema,
        resume: ResumeSchema,
    ) -> Dict:
        """
        Calculate mandatory skill score.

        Steps
        -----
        1. Normalize job skills.
        2. Normalize resume skills.
        3. Compute matched/missing/extra skills.
        """

        required_skills = self._normalize_skill_set(
            requirement.mandatory_skills
        )

        candidate_skills = self._normalize_skill_set(
            resume.skills
        )

        matched = sorted(required_skills & candidate_skills)

        missing = sorted(required_skills - candidate_skills)

        extra = sorted(candidate_skills - required_skills)

        if not required_skills:
            return {
                "score": 100.0,
                "matched": [],
                "missing": [],
                "extra": extra,
                "mandatory_met": True,
            }

        score = (
            len(matched)
            / len(required_skills)
        ) * 100

        return {
            "score": round(score, 2),
            "matched": matched,
            "missing": missing,
            "extra": extra,
            "mandatory_met": len(missing) == 0,
        }

    # =====================================================
    # Experience
    # =====================================================

    def _calculate_experience_score(
        self,
        requirement: RequirementSchema,
        resume: ResumeSchema,
    ) -> float:
        """
        Calculate experience score.
        """

        if (
            requirement.experience_min is None
            or resume.total_experience is None
        ):
            return 100.0

        candidate = resume.total_experience
        minimum = requirement.experience_min

        if minimum <= 0:
            return 100.0

        if candidate >= minimum:
            return 100.0

        score = (
            candidate
            / minimum
        ) * 100

        return round(max(score, 0.0), 2)
    # =====================================================
    # Education
    # =====================================================

    def _calculate_education_score(
        self,
        requirement: RequirementSchema,
        resume: ResumeSchema,
    ) -> float:
        """
        Calculate education compatibility score.
        """

        required_education = self._normalize_education_set(
            requirement.education
        )

        if not required_education:
            return 100.0

        candidate_education = self._normalize_education_set(
            resume.education
        )

        if required_education & candidate_education:
            return 100.0

        return 0.0

    # =====================================================
    # Certifications
    # =====================================================

    def _calculate_certification_score(
        self,
        requirement: RequirementSchema,
        resume: ResumeSchema,
    ) -> float:
        """
        Calculate certification score.

        Certification comparison is intentionally kept
        deterministic. Future versions may introduce
        certification normalization similar to skills.
        """

        if not requirement.certifications:
            return 100.0

        required = {
            certification.strip().lower()
            for certification in requirement.certifications
            if certification.strip()
        }

        candidate = {
            certification.strip().lower()
            for certification in resume.certifications
            if certification.strip()
        }

        matched = required & candidate

        score = (
            len(matched)
            / len(required)
        ) * 100

        return round(score, 2)

    # =====================================================
    # Location
    # =====================================================

    def _calculate_location_fit(
        self,
        requirement: RequirementSchema,
        resume: ResumeSchema,
    ) -> LocationFit:
        """
        Calculate location fit.

        Most US IT staffing roles are on-site or hybrid, so
        distance from the job counts. Remote roles, and jobs
        with no stated location, fit every candidate. See
        agents/matching_agent/location.py for the scale.
        """

        return calculate_location_fit(
            requirement,
            resume,
        )

    # =====================================================
    # Recommendation
    # =====================================================

    def _get_recommendation(
        self,
        overall_score: float,
        mandatory_met: bool,
    ) -> str:
        """
        Generate deterministic hiring recommendation.
        """

        if not mandatory_met:
            return "Reject"

        if (
            overall_score
            >= RECOMMENDATION_THRESHOLDS.strong_hire
        ):
            return "Strong Hire"

        if (
            overall_score
            >= RECOMMENDATION_THRESHOLDS.interview
        ):
            return "Interview"

        if (
            overall_score
            >= RECOMMENDATION_THRESHOLDS.review
        ):
            return "Review"

        return "Reject"

    # =====================================================
    # Helper Methods
    # =====================================================

    def _normalize_skill_set(
        self,
        skills: List[str],
    ) -> Set[str]:
        """
        Normalize a collection of skills.

        Returns
        -------
        Set[str]
            Canonical skill names.
        """

        normalized = SkillNormalizer.normalize_list(skills)

        return set(normalized)

    def _normalize_education_set(
        self,
        education: List[str],
    ) -> Set[str]:
        """
        Normalize a collection of education entries.

        Returns
        -------
        Set[str]
            Canonical education names.
        """

        normalized = EducationMapper.normalize_list(
            education
        )

        return set(normalized)  
