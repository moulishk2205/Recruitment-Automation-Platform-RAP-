"""
LLM module for RAP AI Agents using the new Google GenAI SDK.
"""

from google import genai

from shared.config import Settings


def get_client():
    """
    Returns a configured Gemini client.
    """
    return genai.Client(api_key=Settings.GOOGLE_API_KEY)