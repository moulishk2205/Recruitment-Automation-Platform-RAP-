"""
Resume Extraction Agent.

Responsible for communicating with the shared LLM service
and returning the raw response.
"""

from typing import Optional

from agents.base_agent import BaseAgent
from prompts.resume_prompt import RESUME_PROMPT


class ResumeAgent(BaseAgent):
    """
    AI agent responsible for extracting structured
    candidate information from resume text.
    """

    def __init__(self):
        super().__init__()

    def extract(
        self,
        resume_text: str,
        *,
        timeout_seconds: Optional[int] = None,
        max_retries: Optional[int] = None,
    ) -> str:
        """
        Sends the resume text to the shared LLM service.

        Parameters
        ----------
        resume_text : str
        timeout_seconds / max_retries :
            Per-call overrides for callers working inside a caller's HTTP
            timeout. Default to the configured LLM budget.

        Returns
        -------
        str
            Raw JSON string returned by Gemini.
        """

        self.logger.info("Resume extraction started.")

        prompt = RESUME_PROMPT.format(
            resume_text=resume_text
        )

        response = self.llm.generate(
            prompt,
            operation="parse-resume",
            timeout_seconds=timeout_seconds,
            max_retries=max_retries,
        )

        self.logger.info("Resume extraction finished.")

        return response