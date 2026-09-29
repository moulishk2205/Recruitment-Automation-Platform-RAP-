"""
Unit tests for EducationMapper.
"""

from shared.education_mapper import EducationMapper


def test_cse_mapping():
    assert (
        EducationMapper.normalize("B.E CSE")
        == "computer_science"
    )

    assert (
        EducationMapper.normalize(
            "Bachelor of Engineering Computer Science"
        )
        == "computer_science"
    )


def test_it_mapping():
    assert (
        EducationMapper.normalize("B.Tech IT")
        == "information_technology"
    )


def test_ai_mapping():
    assert (
        EducationMapper.normalize(
            "Artificial Intelligence and Data Science"
        )
        == "artificial_intelligence"
    )


def test_unknown_degree():
    assert (
        EducationMapper.normalize("Bachelor of Design")
        == "bachelor of design"
    )


def test_normalize_list():
    degrees = [
        "B.E CSE",
        "B.Tech CSE",
        "MCA",
    ]

    normalized = EducationMapper.normalize_list(degrees)

    assert normalized == [
        "computer_science",
        "mca",
    ]