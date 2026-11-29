"""
Resume inbox provider tests.

Real files in a temp inbox, real MarkItDown conversion (.txt/.md/.html need no
network), real cache on disk. Only the Gemini parse is substituted — by a
scripted parser — so nothing here needs a key or a network.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from types import SimpleNamespace
from typing import Dict, List

import pytest

from core.errors import LlmNotConfiguredError
from core.search_strategy import SearchStrategy
from providers.resume_inbox_source import (
    PARSE_FALLBACK,
    PARSE_LLM,
    ResumeInboxSource,
    fallback_parse,
)
from shared.schemas import ResumeSchema

# Fictional people on IANA-reserved domains.
RESUMES: Dict[str, str] = {
    "email/priya_resume.txt": (
        "Priya Example\nSenior Python Engineer\npriya@example.com\n"
        "+1 555 010 0101\nSkills: Python, Django, AWS\n"
    ),
    "monster/arun_cv.md": (
        "# Arun Example\n\nJava developer\n\narun@example.org\n\n- Java\n- Spring Boot\n"
    ),
    "dice/meera.html": (
        "<html><body><h1>Meera Example</h1><p>Go developer</p>"
        "<p>meera@example.net</p></body></html>"
    ),
    "direct_cv.txt": "Ravi Example\nPython developer\nravi@example.com\n",
    "referrals/elena.txt": "Elena Example\nRust developer\nelena@example.com\n",
}

PARSED: Dict[str, ResumeSchema] = {
    "priya@example.com": ResumeSchema(
        full_name="Priya Example",
        email="priya@example.com",
        skills=["Python", "Django", "AWS"],
        github="https://github.com/priya-example",
        linkedin="https://www.linkedin.com/in/priya-example",
    ),
    "arun@example.org": ResumeSchema(
        full_name="Arun Example", email="arun@example.org", skills=["Java", "Spring Boot"]
    ),
    "meera@example.net": ResumeSchema(
        full_name="Meera Example", email="meera@example.net", skills=["Go"]
    ),
    "ravi@example.com": ResumeSchema(
        full_name="Ravi Example", email="ravi@example.com", skills=["Python"]
    ),
    "elena@example.com": ResumeSchema(
        full_name="Elena Example", email="elena@example.com", skills=["Rust"]
    ),
}


class ScriptedParser:
    """Stand-in for the Gemini resume path: looks the result up by email."""

    def __init__(self) -> None:
        self.calls: List[str] = []

    def __call__(self, text: str) -> ResumeSchema:
        self.calls.append(text)
        for email, parsed in PARSED.items():
            if email in text:
                return parsed.model_copy(deep=True)
        raise AssertionError("unexpected resume text")


def failing_parser(text: str) -> ResumeSchema:
    raise LlmNotConfiguredError()


def write_inbox(root: Path, files: Dict[str, str]) -> None:
    for relative, content in files.items():
        path = root / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")


def strategy(**overrides) -> SearchStrategy:
    base = dict(
        job_titles=["Python Developer"],
        mandatory_skills=["Python"],
        preferred_skills=["AWS"],
        keywords=["Python"],
        max_results_per_provider=25,
    )
    base.update(overrides)
    return SearchStrategy(**base)


@pytest.fixture()
def inbox(tmp_path) -> Path:
    root = tmp_path / "resume_inbox"
    write_inbox(root, RESUMES)
    # Infrastructure files that must never be read as resumes.
    write_inbox(root, {"README.md": "# Drop resumes here\n", "email/.gitkeep": ""})
    return root


@pytest.fixture()
def cache_dir(tmp_path) -> Path:
    return tmp_path / "cache"


def by_email(candidates):
    return {c.email: c for c in candidates}


# =============================================================================
# Provider basics
# =============================================================================


class TestProviderContract:
    def test_name_and_readiness(self, tmp_path):
        source = ResumeInboxSource(inbox_dir=tmp_path)
        assert source.NAME == "RESUME_INBOX"
        assert source.REQUIRES_CREDENTIALS is False
        assert source.configured is True
        assert source.status().integration_state == "IMPLEMENTED"

    def test_inbox_dir_from_env(self, tmp_path, monkeypatch):
        monkeypatch.setenv("RESUME_INBOX_DIR", str(tmp_path / "elsewhere"))
        assert ResumeInboxSource().inbox_dir == tmp_path / "elsewhere"

    def test_default_inbox_dir_is_in_the_repo(self, monkeypatch):
        monkeypatch.delenv("RESUME_INBOX_DIR", raising=False)
        assert ResumeInboxSource().inbox_dir.parts[-2:] == ("data", "resume_inbox")

    @pytest.mark.asyncio
    async def test_missing_folder_is_an_empty_inbox(self, tmp_path, cache_dir):
        source = ResumeInboxSource(inbox_dir=tmp_path / "absent", cache_dir=cache_dir)
        assert await source.search(strategy()) == []

    @pytest.mark.asyncio
    async def test_unsearchable_strategy_reads_nothing(self, inbox, cache_dir):
        parser = ScriptedParser()
        source = ResumeInboxSource(inbox_dir=inbox, cache_dir=cache_dir, parser=parser)
        empty = SearchStrategy(max_results_per_provider=5)
        assert await source.search(empty) == []
        assert parser.calls == []


# =============================================================================
# Subfolder -> source / method
# =============================================================================


class TestSubfolderProvenance:
    @pytest.mark.asyncio
    async def test_subfolder_decides_source_and_method(self, inbox, cache_dir):
        source = ResumeInboxSource(
            inbox_dir=inbox, cache_dir=cache_dir, parser=ScriptedParser()
        )
        found = by_email(await source.search(strategy()))

        expected = {
            "priya@example.com": ("EMAIL_INBOX", "EMAIL_ATTACHMENT", "email/"),
            "arun@example.org": ("MONSTER", "MANUAL_UPLOAD", "monster/"),
            "meera@example.net": ("DICE", "MANUAL_UPLOAD", "dice/"),
            "ravi@example.com": ("DIRECT", "MANUAL_UPLOAD", "./"),
            "elena@example.com": ("DIRECT", "MANUAL_UPLOAD", "referrals/"),
        }
        assert set(found) == set(expected)

        for email, (src, method, folder) in expected.items():
            candidate = found[email]
            assert candidate.source == src
            assert candidate.source_metadata["method"] == method
            assert candidate.source_metadata["evidence"] == (
                f"File {candidate.source_metadata['file_name']} in resume inbox ({folder})"
            )

    @pytest.mark.asyncio
    async def test_candidate_identity_and_metadata(self, inbox, cache_dir):
        source = ResumeInboxSource(
            inbox_dir=inbox, cache_dir=cache_dir, parser=ScriptedParser()
        )
        priya = by_email(await source.search(strategy()))["priya@example.com"]

        raw = (inbox / "email/priya_resume.txt").read_bytes()
        assert priya.source_candidate_id == hashlib.sha256(raw).hexdigest()[:16]
        # A file has no page to link to; never a made-up URL.
        assert priya.profile_url is None
        assert priya.retrieved_at.endswith("Z")
        assert "priya@example.com" in priya.resume_text

        meta = priya.source_metadata
        assert meta["file_name"] == "priya_resume.txt"
        assert meta["file_modified_at"].endswith("Z")
        assert meta["parse_quality"] == PARSE_LLM
        assert meta["github"] == "https://github.com/priya-example"
        assert meta["linkedin"] == "https://www.linkedin.com/in/priya-example"
        assert priya.full_name == "Priya Example"
        assert priya.skills == ["Python", "Django", "AWS"]

    @pytest.mark.asyncio
    async def test_html_and_markdown_are_converted(self, inbox, cache_dir):
        parser = ScriptedParser()
        source = ResumeInboxSource(inbox_dir=inbox, cache_dir=cache_dir, parser=parser)
        found = by_email(await source.search(strategy()))

        meera_text = found["meera@example.net"].resume_text
        assert "<html>" not in meera_text and "Meera Example" in meera_text
        assert "Spring Boot" in found["arun@example.org"].resume_text


# =============================================================================
# Cache
# =============================================================================


class TestCache:
    @pytest.mark.asyncio
    async def test_second_run_is_served_from_cache(self, inbox, cache_dir):
        first = ScriptedParser()
        await ResumeInboxSource(inbox_dir=inbox, cache_dir=cache_dir, parser=first).search(
            strategy()
        )
        assert len(first.calls) == len(RESUMES)

        sha = hashlib.sha256((inbox / "email/priya_resume.txt").read_bytes()).hexdigest()
        cached = json.loads((cache_dir / f"{sha}.json").read_text())
        assert cached["sha256"] == sha
        assert cached["parsed"]["full_name"] == "Priya Example"
        # Pipeline-only fields are never cached as if parsed.
        assert "provenance" not in cached["parsed"] and "handle" not in cached["parsed"]

        second = ScriptedParser()
        found = by_email(
            await ResumeInboxSource(
                inbox_dir=inbox, cache_dir=cache_dir, parser=second
            ).search(strategy())
        )
        assert second.calls == []  # Gemini not called again
        assert found["priya@example.com"].full_name == "Priya Example"
        assert found["priya@example.com"].source_metadata["parse_quality"] == PARSE_LLM

    @pytest.mark.asyncio
    async def test_changed_file_is_reparsed(self, inbox, cache_dir):
        await ResumeInboxSource(
            inbox_dir=inbox, cache_dir=cache_dir, parser=ScriptedParser()
        ).search(strategy())

        (inbox / "direct_cv.txt").write_text(RESUMES["direct_cv.txt"] + "Kubernetes\n")
        parser = ScriptedParser()
        await ResumeInboxSource(inbox_dir=inbox, cache_dir=cache_dir, parser=parser).search(
            strategy()
        )
        assert len(parser.calls) == 1

    @pytest.mark.asyncio
    async def test_corrupt_cache_entry_is_reparsed_not_trusted(self, inbox, cache_dir):
        sha = hashlib.sha256((inbox / "direct_cv.txt").read_bytes()).hexdigest()
        cache_dir.mkdir(parents=True)
        (cache_dir / f"{sha}.json").write_text("{not json")

        parser = ScriptedParser()
        found = by_email(
            await ResumeInboxSource(inbox_dir=inbox, cache_dir=cache_dir, parser=parser).search(
                strategy()
            )
        )
        assert found["ravi@example.com"].full_name == "Ravi Example"
        assert len(parser.calls) == len(RESUMES)


# =============================================================================
# Fallback parse
# =============================================================================


class TestFallbackParse:
    @pytest.mark.asyncio
    async def test_llm_unavailable_falls_back_without_inventing(self, inbox, cache_dir):
        source = ResumeInboxSource(
            inbox_dir=inbox, cache_dir=cache_dir, parser=failing_parser
        )
        found = by_email(await source.search(strategy()))

        assert set(found) == set(PARSED)
        priya = found["priya@example.com"]
        assert priya.full_name is None  # never guessed from the text
        assert priya.skills == []
        assert priya.phone == "+1 555 010 0101"
        assert priya.source_metadata["parse_quality"] == PARSE_FALLBACK
        assert priya.source_metadata["fallback_reason"] == "LlmNotConfiguredError"

    @pytest.mark.asyncio
    async def test_fallback_results_are_not_cached(self, inbox, cache_dir):
        await ResumeInboxSource(
            inbox_dir=inbox, cache_dir=cache_dir, parser=failing_parser
        ).search(strategy())
        assert not cache_dir.exists() or not any(cache_dir.iterdir())

        # The next run with Gemini available parses properly.
        parser = ScriptedParser()
        found = by_email(
            await ResumeInboxSource(inbox_dir=inbox, cache_dir=cache_dir, parser=parser).search(
                strategy()
            )
        )
        assert found["priya@example.com"].full_name == "Priya Example"

    @pytest.mark.asyncio
    async def test_llm_failure_stops_retrying_for_the_run(self, inbox, cache_dir):
        calls = []

        def broken(text):
            calls.append(text)
            raise RuntimeError("upstream 503")

        await ResumeInboxSource(inbox_dir=inbox, cache_dir=cache_dir, parser=broken).search(
            strategy()
        )
        assert len(calls) == 1

    @pytest.mark.asyncio
    async def test_default_parser_without_key_falls_back(self, inbox, cache_dir):
        """The real Gemini path, with no key (conftest strips it): fallback."""
        source = ResumeInboxSource(inbox_dir=inbox, cache_dir=cache_dir)
        found = by_email(await source.search(strategy()))
        assert found
        assert {c.source_metadata["parse_quality"] for c in found.values()} == {
            PARSE_FALLBACK
        }

    def test_fallback_extracts_contact_urls_only(self):
        text = (
            "Jane Example\nPhone: (555) 010-0199 | jane@example.com\n"
            "linkedin.com/in/jane-example | https://github.com/jane-example\n"
            "Contributed to github.com/someorg/somerepo. 2015 - 2019 2020\n"
        )
        parsed = fallback_parse(text)
        assert parsed.full_name is None
        assert parsed.email == "jane@example.com"
        assert parsed.phone == "(555) 010-0199"
        assert parsed.linkedin == "https://linkedin.com/in/jane-example"
        assert parsed.github == "https://github.com/jane-example"
        assert parsed.skills == [] and parsed.total_experience is None

    def test_fallback_does_not_read_a_repository_as_a_profile(self):
        parsed = fallback_parse("See github.com/someorg/somerepo and 2018 - 2020 2021")
        assert parsed.github is None
        assert parsed.phone is None


# =============================================================================
# Skipping
# =============================================================================


class TestSkipping:
    @pytest.mark.asyncio
    async def test_unsupported_files_are_skipped_with_a_reason(self, inbox, cache_dir):
        (inbox / "email" / "photo.png").write_bytes(b"\x89PNG\r\n")
        (inbox / "monster" / "notes.rtf").write_text("{\\rtf1 hello}")
        (inbox / "dice" / "~$lock.docx").write_bytes(b"lock")

        parser = ScriptedParser()
        source = ResumeInboxSource(inbox_dir=inbox, cache_dir=cache_dir, parser=parser)
        found = await source.search(strategy())

        assert len(found) == len(RESUMES)
        skipped = dict(source.last_skipped)
        assert "unsupported file type '.png'" == skipped["email/photo.png"]
        assert "unsupported file type '.rtf'" == skipped["monster/notes.rtf"]
        assert skipped["dice/~$lock.docx"] == "office lock file"
        # README and .gitkeep are not resumes and never reach the parser.
        assert all("Drop resumes here" not in text for text in parser.calls)
        assert "README.md" not in skipped

    @pytest.mark.asyncio
    async def test_empty_text_is_skipped(self, inbox, cache_dir):
        (inbox / "blank.txt").write_text("   \n")
        source = ResumeInboxSource(
            inbox_dir=inbox, cache_dir=cache_dir, parser=ScriptedParser()
        )
        await source.search(strategy())
        assert "no extractable text" in dict(source.last_skipped)["blank.txt"]

    @pytest.mark.asyncio
    async def test_conversion_failure_skips_only_that_file(self, inbox, cache_dir):
        def converter(path: Path) -> str:
            if path.name == "meera.html":
                raise ValueError("corrupt")
            return path.read_text()

        source = ResumeInboxSource(
            inbox_dir=inbox, cache_dir=cache_dir, parser=ScriptedParser(), converter=converter
        )
        found = by_email(await source.search(strategy()))
        assert "meera@example.net" not in found
        assert len(found) == len(RESUMES) - 1
        assert dict(source.last_skipped)["dice/meera.html"] == (
            "text extraction failed (ValueError)"
        )

    @pytest.mark.asyncio
    async def test_identical_copy_in_the_same_source_is_read_once(self, inbox, cache_dir):
        (inbox / "email" / "copy.txt").write_text(RESUMES["email/priya_resume.txt"])
        parser = ScriptedParser()
        source = ResumeInboxSource(inbox_dir=inbox, cache_dir=cache_dir, parser=parser)
        found = await source.search(strategy())

        assert [c.email for c in found].count("priya@example.com") == 1
        assert "duplicate" in dict(source.last_skipped)["email/priya_resume.txt"]


# =============================================================================
# Ordering
# =============================================================================


class TestOrdering:
    @pytest.mark.asyncio
    async def test_ordered_by_skill_overlap_and_capped(self, inbox, cache_dir):
        source = ResumeInboxSource(
            inbox_dir=inbox, cache_dir=cache_dir, parser=ScriptedParser()
        )
        found = await source.search(strategy(max_results_per_provider=2))

        # Priya has Python + AWS (mandatory + preferred); Ravi has Python only.
        assert [c.email for c in found] == ["priya@example.com", "ravi@example.com"]

    @pytest.mark.asyncio
    async def test_fallback_candidates_ordered_by_text_mentions(self, inbox, cache_dir):
        source = ResumeInboxSource(
            inbox_dir=inbox, cache_dir=cache_dir, parser=failing_parser
        )
        found = await source.search(strategy(mandatory_skills=["Rust"], preferred_skills=[]))
        assert found[0].email == "elena@example.com"
        # Ordering only — the text mention never becomes a skill.
        assert found[0].skills == []


# =============================================================================
# Resume parser: pipeline-only fields
# =============================================================================


class TestLlmCannotClaimProvenance:
    def test_parser_strips_pipeline_only_fields(self):
        from agents.resume_agent.parser import ResumeParser

        parsed = ResumeParser.parse(
            json.dumps(
                {
                    "full_name": "Jane Example",
                    "skills": ["Python"],
                    "provenance": [{"source": "LINKEDIN", "source_candidate_id": "x"}],
                    "handle": "made-up",
                }
            )
        )
        assert parsed.full_name == "Jane Example"
        assert parsed.provenance == []
        assert parsed.handle is None

    def test_resume_prompt_does_not_mention_pipeline_fields(self):
        from prompts.resume_prompt import RESUME_PROMPT

        assert '"provenance"' not in RESUME_PROMPT
        assert '"handle"' not in RESUME_PROMPT


# =============================================================================
# IMAP pull script (no server: fake messages)
# =============================================================================


def attachment(filename, payload, content_type="application/octet-stream"):
    return SimpleNamespace(filename=filename, payload=payload, content_type=content_type)


class TestFetchInboxResumesScript:
    def test_saves_resume_attachments_deduplicated_by_content(self, tmp_path):
        from scripts.fetch_inbox_resumes import save_attachments

        dest = tmp_path / "email"
        pdf = b"%PDF-1.4 resume one"
        messages = [
            SimpleNamespace(
                attachments=[
                    attachment("Jane Resume.pdf", pdf),
                    attachment("logo.png", b"\x89PNG", "image/png"),
                ]
            ),
            # Same file forwarded again under another name.
            SimpleNamespace(attachments=[attachment("fwd.pdf", pdf)]),
            SimpleNamespace(
                attachments=[
                    attachment(
                        "cv",
                        b"PK docx bytes",
                        "application/vnd.openxmlformats-officedocument."
                        "wordprocessingml.document",
                    )
                ]
            ),
        ]

        counts = save_attachments(messages, dest)

        assert counts == {
            "messages": 3, "attachments": 4, "saved": 2, "duplicates": 1, "ignored": 1,
        }
        names = sorted(p.name for p in dest.iterdir())
        sha = hashlib.sha256(pdf).hexdigest()
        assert f"{sha[:12]}_Jane_Resume.pdf" in names
        assert any(name.endswith("_cv.docx") for name in names)

        # A re-run saves nothing twice.
        again = save_attachments(messages, dest)
        assert again["saved"] == 0 and again["duplicates"] == 3

    def test_dry_run_writes_nothing(self, tmp_path):
        from scripts.fetch_inbox_resumes import save_attachments

        dest = tmp_path / "email"
        counts = save_attachments(
            [SimpleNamespace(attachments=[attachment("a.pdf", b"%PDF")])], dest, dry_run=True
        )
        assert counts["saved"] == 1
        assert not dest.exists()

    def test_missing_configuration_exits_without_connecting(self, monkeypatch, capsys):
        from scripts import fetch_inbox_resumes

        for name in ("IMAP_HOST", "IMAP_USER", "IMAP_PASSWORD"):
            monkeypatch.delenv(name, raising=False)
        monkeypatch.setattr(
            fetch_inbox_resumes, "fetch", lambda *a, **k: pytest.fail("must not connect")
        )
        assert fetch_inbox_resumes.main([]) == 2

    def test_failure_message_never_contains_credentials(self, monkeypatch, capsys):
        from scripts import fetch_inbox_resumes

        monkeypatch.setenv("IMAP_HOST", "imap.example.com")
        monkeypatch.setenv("IMAP_USER", "recruiter@example.com")
        monkeypatch.setenv("IMAP_PASSWORD", "hunter2-secret")

        def boom(*args, **kwargs):
            raise RuntimeError("LOGIN failed for recruiter@example.com / hunter2-secret")

        monkeypatch.setattr(fetch_inbox_resumes, "fetch", boom)
        assert fetch_inbox_resumes.main([]) == 1

        output = capsys.readouterr().out
        assert "hunter2-secret" not in output
        assert "recruiter@example.com" not in output

    def test_mailbox_is_opened_read_only_and_never_marks_seen(self, monkeypatch, tmp_path):
        """fetch() must EXAMINE the folder and fetch with mark_seen=False."""
        import imap_tools

        from scripts import fetch_inbox_resumes

        calls = {}

        class FakeFolder:
            def set(self, folder, readonly=False):
                calls["folder"] = (folder, readonly)

        class FakeMailBox:
            def __init__(self, host):
                calls["host"] = host
                self.folder = FakeFolder()

            def login(self, user, password, initial_folder="INBOX"):
                calls["initial_folder"] = initial_folder
                return self

            def fetch(self, criteria, mark_seen=True, **kwargs):
                calls["mark_seen"] = mark_seen
                return iter([])

            def __getattr__(self, name):
                # Any state-changing call (flag, move, delete, ...) fails loudly.
                raise AssertionError(f"mailbox.{name} must not be called")

            def __enter__(self):
                return self

            def __exit__(self, *exc):
                return False

        monkeypatch.setattr(imap_tools, "MailBox", FakeMailBox)
        counts = fetch_inbox_resumes.fetch(
            "imap.example.com", "u", "p", "Resumes", 7, tmp_path / "email"
        )

        assert counts["messages"] == 0
        assert calls["folder"] == ("Resumes", True)
        assert calls["initial_folder"] is None
        assert calls["mark_seen"] is False
