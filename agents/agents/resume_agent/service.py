"""
Resume Extraction Service.

Coordinates the Resume Agent and Resume Parser.
"""

from typing import Optional

from agents.resume_agent.agent import ResumeAgent
from agents.resume_agent.parser import ResumeParser
from shared.logger import get_logger
from shared.schemas import ResumeSchema


logger = get_logger(__name__)


class ResumeService:
    """
    Public service interface for resume extraction.
    """

    def __init__(self):
        self.agent = ResumeAgent()
        self.parser = ResumeParser()

    def extract_resume(
        self,
        resume_text: str,
        *,
        timeout_seconds: Optional[int] = None,
        max_retries: Optional[int] = None,
    ) -> ResumeSchema:
        """
        Extract structured candidate information from resume text.

        Parameters
        ----------
        resume_text : str

        Returns
        -------
        ResumeSchema
        """

        logger.info("Resume extraction service started.")

        raw_response = self.agent.extract(
            resume_text,
            timeout_seconds=timeout_seconds,
            max_retries=max_retries,
        )

        resume = self.parser.parse(raw_response)

        logger.info("Resume extraction completed.")

        return resume