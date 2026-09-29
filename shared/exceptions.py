"""
Custom exceptions used across RAP AI Agents.
"""


class RAPAIException(Exception):
    """Base exception for RAP AI."""


class LLMError(RAPAIException):
    """Raised when the LLM request fails."""


class ParsingError(RAPAIException):
    """Raised when AI response parsing fails."""