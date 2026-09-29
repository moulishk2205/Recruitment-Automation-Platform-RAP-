"""
Requirement Extraction Agent.
"""

from agents.base_agent import BaseAgent
from prompts.requirement_prompt import REQUIREMENT_PROMPT


class RequirementAgent(BaseAgent):
    """
    AI agent responsible for extracting structured
    recruitment requirements from a Job Description.
    """

    def __init__(self):
        super().__init__()

    def extract(self, job_description: str) -> str:

        self.logger.info("Requirement extraction started.")

        prompt = REQUIREMENT_PROMPT.format(
            job_description=job_description
        )

        response = self.llm.generate(prompt)

        self.logger.info("Requirement extraction finished.")

        return response