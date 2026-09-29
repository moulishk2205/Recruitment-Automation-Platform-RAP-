"""
Enterprise Skill Normalizer

This module normalizes technology names into canonical forms
before matching candidates with job requirements.
"""

from __future__ import annotations

import re
from typing import Iterable, List


# ==========================================================
# Enterprise Skill Alias Dictionary
# ==========================================================

SKILL_ALIASES = {
    # Python
    "python3": "python",
    "python 3": "python",
    "py": "python",

    # JavaScript
    "javascript": "javascript",
    "js": "javascript",

    # TypeScript
    "typescript": "typescript",
    "ts": "typescript",

    # Node
    "node.js": "nodejs",
    "node js": "nodejs",
    "nodejs": "nodejs",

    # React
    "reactjs": "react",
    "react.js": "react",
    "react js": "react",
    "react": "react",

    # Next
    "nextjs": "nextjs",
    "next.js": "nextjs",
    "next js": "nextjs",

    # Vue
    "vue.js": "vue",
    "vuejs": "vue",
    "vue js": "vue",

    # Angular
    "angularjs": "angular",
    "angular js": "angular",

    # SQL Server
    "ms sql": "sqlserver",
    "mssql": "sqlserver",
    "sql server": "sqlserver",
    "microsoft sql server": "sqlserver",

    # PostgreSQL
    "postgres": "postgresql",
    "postgres sql": "postgresql",
    "postgresql": "postgresql",

    # MongoDB
    "mongo": "mongodb",
    "mongodb": "mongodb",

    # C#
    "c#": "csharp",
    "c sharp": "csharp",

    # C++
    "c++": "cpp",

    # .NET
    ".net": "dotnet",
    ".net core": "dotnet",
    "asp.net": "dotnet",
    "asp.net core": "dotnet",

    # AWS
    "amazon web services": "aws",

    # GCP
    "google cloud": "gcp",
    "google cloud platform": "gcp",

    # Azure
    "microsoft azure": "azure",

    # Docker
    "docker": "docker",

    # Kubernetes
    "k8s": "kubernetes",

    # AI
    "machine learning": "ml",
    "deep learning": "dl",
    "artificial intelligence": "ai",

    # NLP
    "natural language processing": "nlp",

    # LLM
    "large language models": "llm",
}


# ==========================================================
# Skill Normalizer
# ==========================================================

class SkillNormalizer:
    """
    Enterprise skill normalization utility.
    """

    @staticmethod
    def normalize(skill: str) -> str:
        """
        Normalize a single skill.
        """

        skill = skill.strip().lower()

        skill = re.sub(r"\s+", " ", skill)

        return SKILL_ALIASES.get(skill, skill)

    @classmethod
    def normalize_list(
        cls,
        skills: Iterable[str],
    ) -> List[str]:
        """
        Normalize a collection of skills.
        """

        normalized = {
            cls.normalize(skill)
            for skill in skills
            if skill and skill.strip()
        }

        return sorted(normalized)