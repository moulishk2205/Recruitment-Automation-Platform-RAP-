"""
Requirement Extraction Service.

Coordinates the Requirement Agent and Requirement Parser.
"""

from typing import Optional
from agents.requirement_agent.agent import RequirementAgent
from agents.requirement_agent.parser import RequirementParser
from shared.logger import get_logger
from shared.schemas import RequirementSchema


logger = get_logger(__name__)


class RequirementService:
    """
    Public service interface for requirement extraction.
    """

    def __init__(self):
        self.agent = RequirementAgent()
        self.parser = RequirementParser()

    def extract_requirement(
        self,
        job_description: str,
        *,
        timeout_seconds: Optional[int] = None,
        max_retries: Optional[int] = None,
    ) -> RequirementSchema:
        """
        Extract structured requirements from a Job Description.
        """

        logger.info("Requirement extraction service started.")

        raw_response = self.agent.extract(
            job_description,
            timeout_seconds=timeout_seconds,
            max_retries=max_retries,
        )

        requirement = self.parser.parse(raw_response)

        logger.info("Requirement extraction completed.")

        return requirement