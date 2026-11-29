"""
Requirement Response Parser.

Converts the raw Gemini response into a validated RequirementSchema.
"""

import json

from pydantic import ValidationError

from shared.exceptions import ParsingError
from shared.schemas import RequirementSchema
from shared.logger import get_logger


logger = get_logger(__name__)


class RequirementParser:
    """
    Parses and validates Requirement Agent responses.
    """

    @staticmethod
    def parse(response_text: str) -> RequirementSchema:
        """
        Convert Gemini response into RequirementSchema.
        """

        logger.info("Parsing Gemini response.")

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
            )

        try:
            requirement = RequirementSchema(**data)

        except ValidationError as e:
            logger.error("Schema validation failed.")
            raise ParsingError(
                f"Schema validation failed:\n{e}"
            )

        logger.info("Requirement successfully parsed.")

        return requirement