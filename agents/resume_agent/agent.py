"""
Resume Extraction Agent.

Responsible for communicating with the shared LLM service
and returning the raw response.
"""

from agents.base_agent import BaseAgent
from prompts.resume_prompt import RESUME_PROMPT


class ResumeAgent(BaseAgent):
    """
    AI agent responsible for extracting structured
    candidate information from resume text.
    """

    def __init__(self):
        super().__init__()

    def extract(self, resume_text: str) -> str:
        """
        Sends the resume text to the shared LLM service.

        Parameters
        ----------
        resume_text : str

        Returns
        -------
        str
            Raw JSON string returned by Gemini.
        """

        self.logger.info("Resume extraction started.")

        prompt = RESUME_PROMPT.format(
            resume_text=resume_text
        )

        response = self.llm.generate(prompt)

        self.logger.info("Resume extraction finished.")

        return response