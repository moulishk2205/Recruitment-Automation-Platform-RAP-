"""
Service-layer tests: enrichment, LLM resilience, and communication degradation.

These cover the paths that only matter when something goes wrong — a failing
model, a duplicate skill, an unparseable response. They are exactly the paths
that are never exercised by hand and that fail first in production.
"""

from __future__ import annotations

import pytest

from core.errors import LlmFailureError, ValidationFailedError
from services.communication_service import CommunicationDraftService
from services.enrichment_service import EnrichmentService
from services.resume_service import ResumeParsingService
from shared.exceptions import LLMError
from shared.llm_service import LLMService
from shared.schemas import ResumeSchema
from tests.conftest import FailingLLM, FakeLLM


class TestEnrichment:
    def test_normalises_and_dedupes_skill_spellings(self):
        """
        "React.js"/"ReactJS"/"React JS" must collapse to one entry.

        Otherwise a candidate is credited three times for one skill, inflating
        their match score against a requirement that lists React once.
        """
        candidate = ResumeSchema(
            full_name="Test",
            skills=["React.js", "ReactJS", "React JS", "Python"],
        )
        result = EnrichmentService().enrich(candidate)

        lowered = [s.lower() for s in result.skills]
        assert len([s for s in lowered if "react" in s]) == 1
        assert len(result.skills) == 2

    def test_builds_headline_from_role_and_company(self):
        candidate = ResumeSchema(
            full_name="Test",
            current_designation="Senior Java Developer",
            current_company="TechCorp",
        )
        result = EnrichmentService().enrich(candidate)
        assert result.headline == "Senior Java Developer at TechCorp"

    def test_headline_is_none_when_nothing_is_known(self):
        """No facts means no headline — not an invented one."""
        assert EnrichmentService().enrich(ResumeSchema(full_name="X")).headline is None

    def test_headline_never_editorialises(self):
        """
        The headline must contain only stated facts.

        Adjectives like "results-driven" would be unevidenced claims about a
        real person, shown to a recruiter as if extracted from their resume.
        """
        candidate = ResumeSchema(
            full_name="Test",
            current_designation="Developer",
            current_company="Acme",
        )
        headline = EnrichmentService().enrich(candidate).headline.lower()
        for adjective in ("experienced", "skilled", "strong", "excellent", "proven"):
            assert adjective not in headline

    def test_empty_skills_yields_none_not_empty_list(self):
        result = EnrichmentService().enrich(ResumeSchema(full_name="X", skills=[]))
        assert result.skills is None

    def test_blank_skills_are_dropped(self):
        # Normalisation canonicalises to lower case; that IS the canonical form.
        candidate = ResumeSchema(full_name="X", skills=["Java", "", "   "])
        assert EnrichmentService().enrich(candidate).skills == ["java"]

    def test_location_passes_through(self):
        candidate = ResumeSchema(full_name="X", location="Chennai")
        assert EnrichmentService().enrich(candidate).location == "Chennai"

    def test_profile_url_is_not_fetched(self):
        """
        The service must never retrieve an external profile page.

        Doing so requires authorised API access; scraping it would breach the
        platform's terms. The URL is provenance only.
        """
        candidate = ResumeSchema(full_name="X", skills=["Java"])
        result = EnrichmentService().enrich(
            candidate, profile_url="https://linkedin.com/in/someone"
        )
        # Nothing from the URL appears in the output — only the supplied skill,
        # in canonical (lower-case) form.
        assert result.skills == ["java"]
        assert result.headline is None


class TestLlmResilience:
    def test_retries_then_raises(self, monkeypatch):
        """After exhausting retries it raises — it does not invent a result."""
        from shared.config import Settings

        monkeypatch.setattr(Settings, "LLM_MAX_RETRIES", 3, raising=False)
        monkeypatch.setattr("time.sleep", lambda *_: None)

        class AlwaysFails:
            def __init__(self):
                self.calls = 0

            class models:  # noqa: N801
                pass

            def generate_content(self, **kwargs):
                raise RuntimeError("boom")

        class Client:
            def __init__(self, counter):
                self.models = self
                self.counter = counter

            def generate_content(self, **kwargs):
                self.counter["n"] += 1
                raise RuntimeError("boom")

        counter = {"n": 0}
        service = LLMService(client=Client(counter))

        with pytest.raises(LLMError):
            service.generate("prompt")

        assert counter["n"] == 3

    def test_empty_response_is_rejected(self, monkeypatch):
        """An empty completion is a failure, not an empty-but-valid result."""
        from shared.config import Settings

        monkeypatch.setattr(Settings, "LLM_MAX_RETRIES", 1, raising=False)

        class Response:
            text = "   "

        class Client:
            def __init__(self):
                self.models = self

            def generate_content(self, **kwargs):
                return Response()

        with pytest.raises(LLMError):
            LLMService(client=Client()).generate("prompt")

    def test_succeeds_on_valid_response(self):
        class Response:
            text = '{"ok": true}'

        class Client:
            def __init__(self):
                self.models = self

            def generate_content(self, **kwargs):
                return Response()

        assert LLMService(client=Client()).generate("prompt") == '{"ok": true}'

    def test_injected_client_needs_no_credential(self):
        """An injected client makes the service usable with no API key."""
        assert LLMService(client=object()).configured is True


class TestResumeParsingGuards:
    def test_rejects_text_too_short_to_be_a_resume(self):
        """A filename or error string must not be sent to the model."""
        with pytest.raises(ValidationFailedError):
            ResumeParsingService(agent_service=object()).parse("cv.pdf")

    def test_rejects_empty_text(self):
        with pytest.raises(ValidationFailedError):
            ResumeParsingService(agent_service=object()).parse("")

    def test_llm_failure_surfaces_as_llm_failure(self):
        class Failing:
            def extract_resume(self, text):
                raise LLMError("model down")

        with pytest.raises(LlmFailureError):
            ResumeParsingService(agent_service=Failing()).parse(
                "A genuinely long enough resume body to pass the length guard."
            )


class TestCommunicationDegradation:
    def test_falls_back_to_template_when_llm_fails(self):
        """
        A failing model must still yield a usable draft.

        Personalisation is an enhancement; losing it must not cost the recruiter
        their message.
        """
        service = CommunicationDraftService(llm=FailingLLM())
        result = service.draft(
            channel="EMAIL",
            context={"candidateName": "Alex", "jobTitle": "Java Developer"},
        )

        assert "Alex" in result.body
        assert "Java Developer" in result.body
        # Falling back is recorded honestly in the provenance.
        assert result.meta.model == "deterministic"

    def test_uses_llm_output_when_available(self):
        service = CommunicationDraftService(llm=FakeLLM(["Polished message body."]))
        result = service.draft(channel="EMAIL", context={"candidateName": "Alex"})
        assert result.body == "Polished message body."

    def test_oversized_sms_from_llm_is_discarded(self):
        """An over-length SMS would split into billed segments; keep the template."""
        service = CommunicationDraftService(llm=FakeLLM(["x" * 500]))
        result = service.draft(channel="SMS", context={"candidateName": "Alex"})
        assert len(result.body) <= 320
        assert result.meta.model == "deterministic"

    def test_personalisation_prompt_forbids_invention(self):
        """The prompt must explicitly bar inventing facts."""
        fake = FakeLLM(["Polished."])
        CommunicationDraftService(llm=fake).draft(
            channel="EMAIL", context={"candidateName": "Alex"}
        )
        prompt = fake.prompts[0].lower()
        assert "do not invent" in prompt
