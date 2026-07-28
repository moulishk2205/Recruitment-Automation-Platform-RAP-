"""
Configuration module for RAP AI Agents.

Loads all application settings from the .env file so every AI agent
uses the same configuration.
"""

import os
from dotenv import load_dotenv

# Load environment variables from .env
load_dotenv()


class Settings:
    """Application configuration."""

    GOOGLE_API_KEY = os.getenv("GOOGLE_API_KEY")
    MODEL_NAME = os.getenv("MODEL_NAME", "gemini-2.5-flash")
    TEMPERATURE = float(os.getenv("TEMPERATURE", "0.2"))
    MAX_OUTPUT_TOKENS = int(os.getenv("MAX_OUTPUT_TOKENS", "2048"))

    @classmethod
    def validate(cls):
        """
        Ensure all required configuration is available.
        """
        if not cls.GOOGLE_API_KEY:
            raise ValueError(
                "GOOGLE_API_KEY is missing. Please check your .env file."
            )


# Validate configuration during startup
Settings.validate()