"""
Unit tests for SkillNormalizer.
"""

from shared.skill_normalizer import SkillNormalizer


def test_python_aliases():
    assert SkillNormalizer.normalize("Python3") == "python"
    assert SkillNormalizer.normalize("python 3") == "python"
    assert SkillNormalizer.normalize("Py") == "python"


def test_node_aliases():
    assert SkillNormalizer.normalize("Node.js") == "nodejs"
    assert SkillNormalizer.normalize("node js") == "nodejs"
    assert SkillNormalizer.normalize("NodeJS") == "nodejs"


def test_react_aliases():
    assert SkillNormalizer.normalize("ReactJS") == "react"
    assert SkillNormalizer.normalize("React.js") == "react"
    assert SkillNormalizer.normalize("React") == "react"


def test_sql_aliases():
    assert SkillNormalizer.normalize("MS SQL") == "sqlserver"
    assert SkillNormalizer.normalize("SQL Server") == "sqlserver"
    assert SkillNormalizer.normalize("Microsoft SQL Server") == "sqlserver"


def test_unknown_skill():
    assert SkillNormalizer.normalize("Terraform") == "terraform"


def test_normalize_list():
    skills = [
        "Python3",
        "python",
        "Node.js",
        "NodeJS",
        "ReactJS",
    ]

    normalized = SkillNormalizer.normalize_list(skills)

    assert normalized == [
        "nodejs",
        "python",
        "react",
    ]