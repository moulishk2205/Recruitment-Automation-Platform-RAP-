"""
Parser for the Ranking Agent.
"""

from __future__ import annotations

import json
import logging

from pydantic import ValidationError

from shared.exceptions import ParsingError

from .models import RankingResult


class RankingParser:
    """
    Parses and validates Gemini ranking responses.
    """

    def __init__(self):
        self.logger = logging.getLogger(__name__)

    def parse(
        self,
        raw_response: str,
        ranking_result: RankingResult,
    ) -> RankingResult:
        """
        Parse Gemini response and merge it with the
        deterministic ranking result.

        Parameters
        ----------
        raw_response : str
            Raw JSON returned by Gemini.

        ranking_result : RankingResult
            Output from RankingService.

        Returns
        -------
        RankingResult
        """

        self.logger.info("Parsing Gemini ranking response.")

        if not raw_response.strip():
            raise ParsingError("Gemini returned an empty response.")

        cleaned = (
            raw_response.replace("```json", "")
            .replace("```", "")
            .strip()
        )

        try:
            ai_result = json.loads(cleaned)

        except json.JSONDecodeError as exc:
            self.logger.exception("Invalid JSON returned by Gemini.")
            raise ParsingError(
                "Invalid JSON returned by Gemini."
            ) from exc

        candidates = ai_result.get("candidates", [])

        if len(candidates) != len(ranking_result.ranked_candidates):
            raise ParsingError(
                "Gemini returned an invalid number of ranked candidates."
            )

        for ranked_candidate, ai_candidate in zip(
            ranking_result.ranked_candidates,
            candidates,
        ):
            ranked_candidate.summary = ai_candidate.get(
                "summary",
                "",
            )

            ranked_candidate.strengths = ai_candidate.get(
                "strengths",
                [],
            )

            ranked_candidate.weaknesses = ai_candidate.get(
                "weaknesses",
                [],
            )

        try:
            result = RankingResult(
                **ranking_result.model_dump()
            )

        except ValidationError as exc:
            self.logger.exception(
                "Ranking schema validation failed."
            )

            raise ParsingError(
                f"Ranking schema validation failed:\n{exc}"
            ) from exc

        self.logger.info(
            "Ranking response successfully parsed."
        )

        return result