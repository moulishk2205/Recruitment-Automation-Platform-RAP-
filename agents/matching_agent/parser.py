"""
Parser for the Matching Agent.
"""

from __future__ import annotations

import json
import logging

from pydantic import ValidationError

from shared.exceptions import ParsingError
from shared.schemas import MatchResultSchema


class MatchingParser:
    """
    Parses and validates Gemini matching responses.
    """

    def __init__(self):
        self.logger = logging.getLogger(__name__)

    def parse(
        self,
        raw_response: str,
        calculated_result: dict,
    ) -> MatchResultSchema:
        """
        Parse Gemini response and merge it with the
        deterministic matching result.

        Parameters
        ----------
        raw_response : str
            Raw JSON returned by Gemini.

        calculated_result : dict
            Output from MatchingCalculator.

        Returns
        -------
        MatchResultSchema
        """

        self.logger.info("Parsing Gemini matching response.")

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
            raise ParsingError("Invalid JSON returned by Gemini.") from exc

        final_result = {
            **calculated_result,
            "recommendation": ai_result.get(
                "recommendation",
                calculated_result["recommendation"],
            ),
            "summary": ai_result.get(
                "summary",
                "",
            ),
        }

        try:
            result = MatchResultSchema(**final_result)

        except ValidationError as exc:
            self.logger.exception("Matching schema validation failed.")
            raise ParsingError(
                f"Matching schema validation failed:\n{exc}"
            ) from exc

        self.logger.info("Matching response successfully parsed.")

        return result