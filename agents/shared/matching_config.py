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

    Location carries 0.15 because most US IT staffing roles
    are on-site or hybrid. The other four were scaled by 0.85
    to make room, so their proportions to each other are
    unchanged (previously 0.50 / 0.25 / 0.15 / 0.10).
    """

    skills: float = 0.425
    experience: float = 0.2125
    education: float = 0.1275
    certifications: float = 0.085
    location: float = 0.15


# ==========================================================
# Location Fit
# ==========================================================

@dataclass(frozen=True)
class LocationFitConfig:
    """
    Location fit (0.0 - 1.0) for each relationship between
    the candidate's location and the job's.

    Hybrid roles are location-bound and scored like on-site
    ones. A missing candidate location is neutral rather than
    a mismatch: absent data is not evidence of distance.
    """

    remote_role: float = 1.0
    no_job_location: float = 1.0
    same_city: float = 1.0
    # The job names only a state or country and the candidate is in it.
    in_job_area: float = 1.0
    same_state: float = 0.7
    willing_to_relocate: float = 0.6
    candidate_location_unknown: float = 0.5
    elsewhere: float = 0.2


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

LOCATION_FIT = LocationFitConfig()

RECOMMENDATION_THRESHOLDS = RecommendationThresholds()

SKILL_MATCHING = SkillMatchingConfig()

EXPERIENCE_CONFIG = ExperienceConfig()

EDUCATION_CONFIG = EducationConfig()