"""
Matching Service

Coordinates deterministic scoring and AI-generated summaries.
"""

from __future__ import annotations

import logging

from agents.matching_agent.agent import MatchingAgent
from agents.matching_agent.calculator import MatchingCalculator
from agents.matching_agent.parser import MatchingParser
from shared.schemas import (
    MatchResultSchema,
    RequirementSchema,
    ResumeSchema,
)


class MatchingService:
    """
    Public service for candidate-job matching.
    """

    def __init__(self):
        self.logger = logging.getLogger(__name__)

        self.calculator = MatchingCalculator()
        self.agent = MatchingAgent()
        self.parser = MatchingParser()

    def match(
        self,
        requirement: RequirementSchema,
        resume: ResumeSchema,
    ) -> MatchResultSchema:
        """
        Match a candidate against a job requirement.

        Parameters
        ----------
        requirement : RequirementSchema

        resume : ResumeSchema

        Returns
        -------
        MatchResultSchema
        """

        self.logger.info("Matching service started.")

        # Step 1
        calculated_result = self.calculator.calculate(
            requirement,
            resume,
        )

        # Step 2
        raw_response = self.agent.run(calculated_result)

        # Step 3
        final_result = self.parser.parse(
            raw_response,
            calculated_result,
        )

        self.logger.info("Matching service completed.")

        return final_result