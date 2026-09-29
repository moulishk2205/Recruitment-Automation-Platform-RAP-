"""
Enterprise Matching Configuration

This module contains all configurable business rules used by the
Recruitment Automation Platform (RAP).

The Matching Calculator and future AI agents should always read
their business rules from this file instead of hardcoding values.
"""

from dataclasses import dataclass


# ==========================================================
# Scoring Weights
# ==========================================================

@dataclass(frozen=True)
class ScoreWeights:
    """
    Fractional contribution of each category
    towards the final matching score.

    Total should always equal 1.0.
    """

    skills: float = 0.50
    experience: float = 0.25
    education: float = 0.15
    certifications: float = 0.10


# ==========================================================
# Recommendation Thresholds
# ==========================================================

@dataclass(frozen=True)
class RecommendationThresholds:
    """
    Score thresholds for hiring recommendations.
    """

    strong_hire: float = 90.0
    interview: float = 75.0
    review: float = 60.0


# ==========================================================
# Skill Matching Configuration
# ==========================================================

@dataclass(frozen=True)
class SkillMatchingConfig:
    """
    Configuration controlling skill comparison.
    """

    ignore_case: bool = True
    remove_special_characters: bool = True
    trim_whitespace: bool = True
    use_alias_dictionary: bool = True


# ==========================================================
# Experience Matching Configuration
# ==========================================================

@dataclass(frozen=True)
class ExperienceConfig:
    """
    Experience comparison settings.
    """

    allow_overqualified_candidates: bool = True
    minimum_partial_score: float = 0.0


# ==========================================================
# Education Matching Configuration
# ==========================================================

@dataclass(frozen=True)
class EducationConfig:
    """
    Education normalization settings.
    """

    enable_degree_mapping: bool = True


# ==========================================================
# Global Configuration Objects
# ==========================================================

SCORE_WEIGHTS = ScoreWeights()

RECOMMENDATION_THRESHOLDS = RecommendationThresholds()

SKILL_MATCHING = SkillMatchingConfig()

EXPERIENCE_CONFIG = ExperienceConfig()

EDUCATION_CONFIG = EducationConfig()