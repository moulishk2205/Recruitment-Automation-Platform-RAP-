"""
Base Agent.

Provides shared functionality for all AI agents.
"""

from abc import ABC

from shared.llm_service import LLMService
from shared.logger import get_logger


class BaseAgent(ABC):
    """
    Base class for all AI agents.
    """

    def __init__(self):
        self.llm = LLMService()
        self.logger = get_logger(self.__class__.__module__)