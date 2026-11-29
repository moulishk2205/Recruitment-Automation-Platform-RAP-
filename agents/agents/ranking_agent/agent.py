"""
Ranking Agent

Generates recruiter-friendly insights for ranked candidates
based on deterministic ranking results.
"""

from __future__ import annotations

import json

from agents.base_agent import BaseAgent
from prompts.ranking_prompt import RANKING_PROMPT


class RankingAgent(BaseAgent):
    """
    Ranking Agent responsible for generating
    recruiter-friendly insights using Gemini.
    """

    def run(
        self,
        ranking_result: dict,
    ) -> str:
        """
        Generate recruiter-friendly insights from
        deterministic ranking results.

        Parameters
        ----------
        ranking_result : dict
            Output from RankingService.

        Returns
        -------
        str
            Raw JSON response returned by Gemini.
        """

        self.logger.info("Ranking insight generation started.")

        prompt = RANKING_PROMPT.format(
            ranking_result=json.dumps(
                ranking_result,
                indent=4,
                ensure_ascii=False,
            )
        )

        response = self.llm.generate(prompt)

        self.logger.info("Ranking insight generation completed.")

        return response