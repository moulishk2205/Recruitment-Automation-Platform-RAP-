"""
Requirement Extraction Agent.
"""

from typing import Optional
from agents.base_agent import BaseAgent
from prompts.requirement_prompt import REQUIREMENT_PROMPT


class RequirementAgent(BaseAgent):
    """
    AI agent responsible for extracting structured
    recruitment requirements from a Job Description.
    """

    def __init__(self):
        super().__init__()

    def extract(
        self,
        job_description: str,
        *,
        timeout_seconds: Optional[int] = None,
        max_retries: Optional[int] = None,
    ) -> str:

        self.logger.info("Requirement extraction started.")

        prompt = REQUIREMENT_PROMPT.format(
            job_description=job_description
        )

        response = self.llm.generate(
            prompt,
            operation="parse-requirement",
            timeout_seconds=timeout_seconds,
            max_retries=max_retries,
        )

        self.logger.info("Requirement extraction finished.")

        return response