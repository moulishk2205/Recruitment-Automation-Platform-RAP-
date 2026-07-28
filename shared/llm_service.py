"""
Shared LLM Service.

Provides a reusable interface for interacting with Gemini.
"""

import time

from google.genai import types

from shared.config import Settings
from shared.exceptions import LLMError
from shared.llm import get_client
from shared.logger import get_logger


logger = get_logger(__name__)


class LLMService:
    """
    Shared service for communicating with Gemini.
    """

    MAX_RETRIES = 3

    def __init__(self):
        self.client = get_client()

    def generate(self, prompt: str) -> str:
        """
        Generate a response from Gemini.
        """

        for attempt in range(1, self.MAX_RETRIES + 1):

            try:

                logger.info(
                    f"LLM Request (Attempt {attempt}/{self.MAX_RETRIES})"
                )

                start = time.perf_counter()

                response = self.client.models.generate_content(
                    model=Settings.MODEL_NAME,
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        temperature=Settings.TEMPERATURE,
                        max_output_tokens=Settings.MAX_OUTPUT_TOKENS,
                    ),
                )

                elapsed = time.perf_counter() - start

                logger.info(
                    f"LLM completed in {elapsed:.2f} seconds."
                )

                if response.text is None or not response.text.strip():
                    raise LLMError("Empty response received from Gemini.")

                return response.text

            except Exception as e:

                logger.warning(
                    f"LLM attempt {attempt} failed: {e}"
                )

                if attempt == self.MAX_RETRIES:
                    raise LLMError(
                        f"LLM request failed after {self.MAX_RETRIES} attempts."
                    ) from e

                time.sleep(2)