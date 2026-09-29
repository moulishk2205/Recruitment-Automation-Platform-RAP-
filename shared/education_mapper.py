"""
Enterprise Education Mapper

This module standardizes educational qualifications into
canonical categories for deterministic matching.

Different ways of expressing the same degree are normalized
to a single canonical representation.
"""

from __future__ import annotations

import re
from typing import Iterable, List


# ==========================================================
# Degree Alias Dictionary
# ==========================================================

DEGREE_ALIASES = {

    # ======================================================
    # Computer Science
    # ======================================================

    "b.e computer science": "computer_science",
    "be computer science": "computer_science",
    "b.tech computer science": "computer_science",
    "btech computer science": "computer_science",

    "b.e cse": "computer_science",
    "be cse": "computer_science",
    "b.tech cse": "computer_science",
    "btech cse": "computer_science",

    "bachelor of engineering computer science": "computer_science",
    "bachelor of technology computer science": "computer_science",
    "bachelor of engineering cse": "computer_science",
    "bachelor of technology cse": "computer_science",

    "computer science engineering": "computer_science",

    # ======================================================
    # Information Technology
    # ======================================================

    "b.e information technology": "information_technology",
    "be information technology": "information_technology",
    "b.tech information technology": "information_technology",
    "btech information technology": "information_technology",

    "b.e it": "information_technology",
    "be it": "information_technology",
    "b.tech it": "information_technology",
    "btech it": "information_technology",

    "bachelor of engineering information technology": "information_technology",
    "bachelor of technology information technology": "information_technology",
    "information technology engineering": "information_technology",

    # ======================================================
    # Artificial Intelligence
    # ======================================================

    "artificial intelligence": "artificial_intelligence",
    "artificial intelligence and data science": "artificial_intelligence",
    "ai and ds": "artificial_intelligence",
    "ai & ds": "artificial_intelligence",

    # ======================================================
    # Electronics
    # ======================================================

    "ece": "electronics",
    "electronics and communication engineering": "electronics",
    "b.e ece": "electronics",
    "be ece": "electronics",
    "b.tech ece": "electronics",

    # ======================================================
    # Mechanical
    # ======================================================

    "mechanical engineering": "mechanical",
    "b.e mechanical": "mechanical",
    "be mechanical": "mechanical",
    "b.tech mechanical": "mechanical",

    # ======================================================
    # Civil
    # ======================================================

    "civil engineering": "civil",
    "b.e civil": "civil",
    "be civil": "civil",
    "b.tech civil": "civil",

    # ======================================================
    # Electrical
    # ======================================================

    "electrical engineering": "electrical",
    "electrical and electronics engineering": "electrical",
    "eee": "electrical",

    # ======================================================
    # Higher Education
    # ======================================================

    "mca": "mca",
    "master of computer applications": "mca",

    "mba": "mba",
    "master of business administration": "mba",

    "msc computer science": "msc_cs",
    "m.sc computer science": "msc_cs",
    "master of science computer science": "msc_cs",

    "phd": "phd",
    "doctor of philosophy": "phd",
}


class EducationMapper:
    """
    Enterprise education normalization utility.
    """

    @staticmethod
    def normalize(degree: str) -> str:
        """
        Normalize a single degree.

        Parameters
        ----------
        degree : str
            Raw degree name.

        Returns
        -------
        str
            Canonical degree name.
        """

        if not degree:
            return ""

        degree = degree.strip().lower()

        degree = re.sub(r"\s+", " ", degree)

        return DEGREE_ALIASES.get(degree, degree)

    @classmethod
    def normalize_list(
        cls,
        degrees: Iterable[str],
    ) -> List[str]:
        """
        Normalize a collection of degrees.

        Removes duplicates while preserving
        deterministic ordering.
        """

        normalized = {
            cls.normalize(degree)
            for degree in degrees
            if degree and degree.strip()
        }

        return sorted(normalized)