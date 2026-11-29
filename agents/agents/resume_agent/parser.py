"""
Resume Response Parser.

Converts the raw Gemini response into a validated ResumeSchema.
"""

import json

from pydantic import ValidationError

from shared.exceptions import ParsingError
from shared.logger import get_logger
from shared.schemas import PIPELINE_ONLY_RESUME_FIELDS, ResumeSchema


logger = get_logger(__name__)


class ResumeParser:
    """
    Parses and validates Resume Agent responses.
    """

    @staticmethod
    def parse(response_text: str) -> ResumeSchema:
        """
        Convert Gemini response into ResumeSchema.

        Parameters
        ----------
        response_text : str
            Raw response returned by Gemini.

        Returns
        -------
        ResumeSchema
            Validated ResumeSchema object.
        """

        logger.info("Parsing Gemini resume response.")

        if response_text is None or not response_text.strip():
            logger.error("Empty response received from Gemini.")
            raise ParsingError("Empty response received from Gemini.")

        cleaned = (
            response_text
            .replace("```json", "")
            .replace("```", "")
            .strip()
        )

        try:
            data = json.loads(cleaned)

        except json.JSONDecodeError as e:
            logger.error("Invalid JSON returned by Gemini.")
            raise ParsingError(
                f"Failed to parse JSON: {e}"
            ) from e

        # Provenance and the candidate's stated relocation answer are set by the
        # sourcing pipeline only. A model that returns these keys must not be
        # able to claim where a candidate came from or what they said.
        if isinstance(data, dict):
            for field in PIPELINE_ONLY_RESUME_FIELDS:
                data.pop(field, None)

        try:
            resume = ResumeSchema(**data)

        except ValidationError as e:
            logger.error("Resume schema validation failed.")
            raise ParsingError(
                f"Resume schema validation failed:\n{e}"
            ) from e

        logger.info("Resume successfully parsed.")

        return resume