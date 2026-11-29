"""
Enterprise Compliance Configuration

This module centralizes all configurable business rules
used by the Compliance Agent.

Keeping thresholds here avoids hardcoding values across
multiple rule implementations and allows future policy
changes with minimal code modifications.
"""

from __future__ import annotations

from dataclasses import dataclass


# ==========================================================
# General Configuration
# ==========================================================

MINIMUM_PASS_SCORE = 50.0

MAXIMUM_SCORE = 100.0

MINIMUM_SCORE = 0.0


# ==========================================================
# Experience Configuration
# ==========================================================

@dataclass(frozen=True)
class ExperienceConfig:
    """
    Experience validation settings.
    """

    # Allowed shortage before immediate rejection.
    tolerance_years: float = 1.0

    # Score deducted per missing year.
    deduction_per_year: float = 20.0

    # Maximum possible experience score.
    maximum_score: float = 100.0


EXPERIENCE_CONFIG = ExperienceConfig()


# ==========================================================
# Salary Configuration
# ==========================================================

@dataclass(frozen=True)
class SalaryConfig:
    """
    Salary compliance settings.
    """

    # Acceptable salary variation.
    tolerance_percent: float = 10.0

    maximum_score: float = 100.0


SALARY_CONFIG = SalaryConfig()


# ==========================================================
# Notice Period Configuration
# ==========================================================

@dataclass(frozen=True)
class NoticePeriodConfig:
    """
    Notice period validation settings.
    """

    # Maximum acceptable notice period (days).
    maximum_notice_days: int = 90

    maximum_score: float = 100.0


NOTICE_CONFIG = NoticePeriodConfig()


# ==========================================================
# Location Configuration
# ==========================================================

@dataclass(frozen=True)
class LocationConfig:
    """
    Location validation settings.
    """

    remote_match_score: float = 100.0

    exact_match_score: float = 100.0

    nearby_match_score: float = 80.0

    mismatch_score: float = 40.0


LOCATION_CONFIG = LocationConfig()


# ==========================================================
# Quality Configuration
# ==========================================================

@dataclass(frozen=True)
class QualityConfig:
    """
    Resume quality evaluation settings.
    """

    missing_contact_penalty: float = 20.0

    missing_skills_penalty: float = 20.0

    missing_education_penalty: float = 15.0

    missing_projects_penalty: float = 10.0

    missing_certifications_penalty: float = 5.0

    maximum_score: float = 100.0


QUALITY_CONFIG = QualityConfig()


# ==========================================================
# Confidence Configuration
# ==========================================================

@dataclass(frozen=True)
class ConfidenceConfig:
    """
    Compliance confidence thresholds.
    """

    high_threshold: float = 85.0

    medium_threshold: float = 70.0

    low_threshold: float = 50.0


CONFIDENCE_CONFIG = ConfidenceConfig()