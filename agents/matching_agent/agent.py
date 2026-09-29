"""
Matching Agent

Generates recruiter-friendly summaries and recommendations
based on the deterministic matching results.
"""

from __future__ import annotations

import json

from agents.base_agent import BaseAgent
from prompts.matching_prompt import MATCHING_PROMPT


class MatchingAgent(BaseAgent):
    """
    Matching Agent responsible for generating
    recruiter-friendly summaries using Gemini.
    """

    def run(self, matching_result: dict) -> str:
        """
        Generate an AI summary from deterministic
        matching results.

        Parameters
        ----------
        matching_result : dict
            Output from MatchingCalculator.

        Returns
        -------
        str
            Raw JSON response from Gemini.
        """

        self.logger.info("Matching summary generation started.")

        prompt = MATCHING_PROMPT.format(
            matching_result=json.dumps(
                matching_result,
                indent=4,
                ensure_ascii=False,
            )
        )

        response = self.llm.generate(prompt)

        self.logger.info("Matching summary generation completed.")

        return response