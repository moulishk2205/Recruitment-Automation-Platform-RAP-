"""
Model fallback in ``LLMService``.

When Google reports the primary model overloaded (503), out of quota (429) or
retired (404), the service moves straight to the next configured model instead
of retrying the unavailable one. Ordinary failures still retry with backoff.
"""

from __future__ import annotations

from typing import List

import pytest

import shared.llm_service as llm_module
from shared.config import Settings
from shared.exceptions import LLMError
from shared.llm_service import LLMService


class ApiError(Exception):
    """Shape of google.genai's APIError: an exception carrying ``code``."""

    def __init__(self, code: int, status: str) -> None:
        super().__init__(f"{code} {status}")
        self.code = code


class Response:
    def __init__(self, text: str) -> None:
        self.text = text


class FakeModels:
    def __init__(self, script: dict) -> None:
        # model name -> list of outcomes (Exception to raise, or text to return)
        self.script = {k: list(v) for k, v in script.items()}
        self.calls: List[str] = []

    def generate_content(self, *, model, contents, config):  # noqa: ARG002
        self.calls.append(model)
        outcome = self.script[model].pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        return Response(outcome)


class FakeClient:
    def __init__(self, script: dict) -> None:
        self.models = FakeModels(script)


@pytest.fixture(autouse=True)
def _chain(monkeypatch):
    monkeypatch.setattr(Settings, "MODEL_NAME", "primary", raising=False)
    monkeypatch.setattr(Settings, "LLM_FALLBACK_MODELS", ["fallback"], raising=False)
    monkeypatch.setattr(llm_module.time, "sleep", lambda _s: None)


def test_overloaded_primary_falls_back_immediately():
    client = FakeClient({"primary": [ApiError(503, "UNAVAILABLE")], "fallback": ["ok"]})

    assert LLMService(client=client).generate("p", max_retries=3) == "ok"
    assert client.models.calls == ["primary", "fallback"]


@pytest.mark.parametrize(
    "code,status",
    [(429, "RESOURCE_EXHAUSTED"), (404, "NOT_FOUND"), (504, "DEADLINE_EXCEEDED"), (500, "INTERNAL")],
)
def test_capacity_errors_fall_back(code, status):
    client = FakeClient({"primary": [ApiError(code, status)], "fallback": ["ok"]})

    assert LLMService(client=client).generate("p") == "ok"
    assert client.models.calls == ["primary", "fallback"]


def test_fallback_gets_a_try_even_with_a_single_attempt_budget():
    """Interactive endpoints pass max_retries=1; an overload must not end it."""
    client = FakeClient({"primary": [ApiError(503, "UNAVAILABLE")], "fallback": ["ok"]})

    assert LLMService(client=client).generate("p", max_retries=1) == "ok"


def test_ordinary_errors_retry_the_same_model():
    client = FakeClient({"primary": [ValueError("malformed"), "ok"], "fallback": []})

    assert LLMService(client=client).generate("p", max_retries=3) == "ok"
    assert client.models.calls == ["primary", "primary"]


def test_raises_when_every_model_is_unavailable():
    client = FakeClient(
        {"primary": [ApiError(503, "UNAVAILABLE")], "fallback": [ApiError(503, "UNAVAILABLE")] * 3}
    )

    with pytest.raises(LLMError):
        LLMService(client=client).generate("p", max_retries=1)
    assert client.models.calls == ["primary", "fallback"]


def test_a_hanging_primary_that_times_out_falls_back():
    client = FakeClient({"primary": [TimeoutError("read timed out")], "fallback": ["ok"]})

    assert LLMService(client=client).generate("p", max_retries=1) == "ok"
    assert client.models.calls == ["primary", "fallback"]


def test_deadline_is_never_below_geminis_minimum():
    """Gemini answers 400 to deadlines under 10s; short budgets are raised."""
    seen = []

    class Models(FakeModels):
        def generate_content(self, *, model, contents, config):
            seen.append(config.http_options.timeout)
            return Response("ok")

    client = FakeClient({})
    client.models = Models({})
    LLMService(client=client).generate("p", timeout_seconds=8, max_retries=1)

    assert seen == [10_000]
