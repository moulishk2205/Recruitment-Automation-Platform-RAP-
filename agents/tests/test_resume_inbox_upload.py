"""
Resume inbox upload (``POST /v1/resume-inbox``) tests.

Real multipart bodies through the real route into a temporary inbox
(``RESUME_INBOX_DIR``), then read back by the real ``ResumeInboxSource`` — so the
upload is checked end to end against what the next sourcing run will see.
"""

from __future__ import annotations

import hashlib
import os
import re
from pathlib import Path
from typing import List, Tuple

import pytest

from providers.resume_inbox_source import ResumeInboxSource
from services import resume_inbox_service
from services.resume_inbox_service import (
    UploadedFile,
    display_name,
    parse_multipart_form,
    save_to_inbox,
    stored_name,
)
from shared.schemas import ResumeSchema

# Fictional people on IANA-reserved domains.
PRIYA = b"Priya Example\nSenior Python Engineer\npriya@example.com\nSkills: Python, AWS\n"
ARUN = b"Arun Example\nJava developer\narun@example.org\nSkills: Java\n"


@pytest.fixture()
def inbox(tmp_path, monkeypatch) -> Path:
    root = tmp_path / "resume_inbox"
    monkeypatch.setenv("RESUME_INBOX_DIR", str(root))
    return root


def upload(client, files: List[Tuple[str, bytes]], source="monster", field="files"):
    return client.post(
        "/v1/resume-inbox",
        data={"source": source} if source is not None else {},
        files=[(field, (name, data, "application/octet-stream")) for name, data in files],
    )


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def every_file(root: Path) -> List[Path]:
    return sorted(p for p in root.rglob("*") if p.is_file())


class TestSave:
    def test_saves_into_the_source_folder(self, client, inbox):
        response = upload(client, [("priya_resume.txt", PRIYA), ("arun cv.md", ARUN)])

        assert response.status_code == 200, response.text
        assert response.json() == {
            "saved": [
                {"fileName": "priya_resume.txt", "sha256": sha(PRIYA)},
                {"fileName": "arun cv.md", "sha256": sha(ARUN)},
            ],
            "duplicates": [],
            "rejected": [],
        }
        assert every_file(inbox) == sorted(
            [
                inbox / "monster" / f"{sha(PRIYA)[:12]}_priya_resume.txt",
                inbox / "monster" / f"{sha(ARUN)[:12]}_arun_cv.md",
            ]
        )
        assert (inbox / "monster" / f"{sha(PRIYA)[:12]}_priya_resume.txt").read_bytes() == PRIYA

    @pytest.mark.parametrize(
        "source, folder", [("email", "email"), ("dice", "dice"), ("other", ""), ("MONSTER", "monster")]
    )
    def test_source_decides_the_folder(self, client, inbox, source, folder):
        assert upload(client, [("cv.txt", PRIYA)], source=source).status_code == 200
        expected_dir = inbox / folder if folder else inbox
        assert [p.parent for p in every_file(inbox)] == [expected_dir]

    def test_next_sourcing_run_picks_the_files_up_with_their_provenance(self, client, inbox, tmp_path):
        upload(client, [("priya_resume.txt", PRIYA)], source="monster")
        upload(client, [("arun.txt", ARUN)], source="other")

        def parser(text: str) -> ResumeSchema:
            email = "priya@example.com" if "priya" in text else "arun@example.org"
            return ResumeSchema(full_name="Someone Example", email=email, skills=["Python"])

        candidates = ResumeInboxSource(
            inbox_dir=inbox, cache_dir=tmp_path / "cache", parser=parser
        ).load_candidates()

        by_email = {c.email: c for c in candidates}
        assert by_email["priya@example.com"].source == "MONSTER"
        assert by_email["priya@example.com"].source_metadata["method"] == "MANUAL_UPLOAD"
        assert by_email["priya@example.com"].source_candidate_id == sha(PRIYA)[:16]
        assert by_email["arun@example.org"].source == "DIRECT"

    def test_non_ascii_names(self, client, inbox):
        response = upload(client, [("résumé José.txt", PRIYA)])
        assert response.json()["saved"][0]["fileName"] == "résumé José.txt"
        assert every_file(inbox)[0].name == f"{sha(PRIYA)[:12]}_resume_Jose.txt"


class TestDuplicates:
    def test_same_content_uploaded_twice(self, client, inbox):
        upload(client, [("priya.txt", PRIYA)])
        response = upload(client, [("priya-again.txt", PRIYA)], source="dice")

        assert response.json()["duplicates"] == [{"fileName": "priya-again.txt", "sha256": sha(PRIYA)}]
        assert response.json()["saved"] == []
        assert len(every_file(inbox)) == 1

    def test_duplicate_of_a_file_already_anywhere_in_the_inbox(self, client, inbox):
        (inbox / "email").mkdir(parents=True)
        (inbox / "email" / "from_mail.txt").write_bytes(PRIYA)

        body = upload(client, [("priya.txt", PRIYA)], source="monster").json()

        assert body["duplicates"] == [{"fileName": "priya.txt", "sha256": sha(PRIYA)}]

    def test_duplicate_within_one_upload(self, client, inbox):
        body = upload(client, [("a.txt", PRIYA), ("b.txt", PRIYA)]).json()
        assert [f["fileName"] for f in body["saved"]] == ["a.txt"]
        assert [f["fileName"] for f in body["duplicates"]] == ["b.txt"]


class TestReject:
    def test_unsupported_empty_and_lock_files(self, client, inbox):
        body = upload(
            client,
            [
                ("setup.exe", b"MZ..."),
                ("noext", b"text"),
                ("empty.pdf", b""),
                ("~$cv.docx", b"lock"),
                ("ok.txt", PRIYA),
            ],
        ).json()

        reasons = {r["fileName"]: r["reason"] for r in body["rejected"]}
        assert "unsupported file type '.exe'" in reasons["setup.exe"]
        assert "unsupported file type '(none)'" in reasons["noext"]
        assert reasons["empty.pdf"] == "empty file"
        assert "lock file" in reasons["~$cv.docx"]
        assert [f["fileName"] for f in body["saved"]] == ["ok.txt"]
        assert len(every_file(inbox)) == 1

    def test_file_over_the_size_limit(self, client, inbox, monkeypatch):
        monkeypatch.setattr(resume_inbox_service, "MAX_FILE_BYTES", 64)
        body = upload(client, [("big.txt", b"x" * 65), ("small.txt", b"y" * 64)]).json()
        assert [r["fileName"] for r in body["rejected"]] == ["big.txt"]
        assert body["rejected"][0]["reason"].startswith("larger than")
        assert [f["fileName"] for f in body["saved"]] == ["small.txt"]

    @pytest.mark.parametrize(
        "source, files, message",
        [
            ("linkedin", [("cv.txt", PRIYA)], "'source' must be one of"),
            (None, [("cv.txt", PRIYA)], "'source' must be one of"),
            ("dice", [], "at least one"),
            ("dice", [(f"cv{i}.txt", PRIYA + bytes([i])) for i in range(21)], "At most 20"),
        ],
    )
    def test_bad_requests(self, client, inbox, source, files, message):
        if files:
            response = upload(client, files, source=source)
        else:
            response = client.post(
                "/v1/resume-inbox", data={"source": source}, files=[("other", ("x.txt", b"x"))]
            )
        assert response.status_code == 422
        assert response.json()["code"] == "VALIDATION_FAILED"
        assert message in response.json()["message"]
        assert not inbox.exists() or every_file(inbox) == []

    def test_not_multipart(self, client, inbox):
        response = client.post("/v1/resume-inbox", json={"source": "dice"})
        assert response.status_code == 422
        assert "multipart/form-data" in response.json()["message"]

    def test_request_over_the_total_limit_is_413(self, client, inbox, monkeypatch):
        import api.routes.candidate_import as route

        monkeypatch.setattr(route, "MAX_UPLOAD_REQUEST_BYTES", 1024)
        response = upload(client, [("cv.txt", b"x" * 4096)])
        assert response.status_code == 413
        assert response.json()["code"] == "PAYLOAD_TOO_LARGE"
        assert not inbox.exists()

    def test_requires_the_bearer_token(self, authed_client, inbox):
        response = upload(authed_client, [("cv.txt", PRIYA)])
        assert response.status_code == 401
        assert not inbox.exists()


class TestPathSafety:
    @pytest.mark.parametrize(
        "name",
        [
            "../../etc/passwd.txt",
            "..\\..\\windows\\evil.pdf",
            "/abs/path/cv.md",
            "....//....//x.html",
            ".hidden.txt",
            "a/../../../b.docx",
            "nul\x00byte.txt",
        ],
    )
    def test_names_cannot_escape_the_inbox(self, client, inbox, tmp_path, name):
        data = PRIYA + name.encode("utf-8", "replace")
        body = upload(client, [(name, data)], source="dice").json()

        assert len(body["saved"]) == 1, body
        assert "/" not in body["saved"][0]["fileName"]
        assert "\\" not in body["saved"][0]["fileName"]
        files = every_file(tmp_path)
        assert files == [p for p in files if inbox / "dice" in p.parents]
        stored = files[0].name
        assert re.fullmatch(
            sha(data)[:12] + r"_[A-Za-z0-9][A-Za-z0-9._-]*\.(txt|pdf|md|html|docx)", stored
        ), stored

    def test_a_subfolder_symlinked_outside_is_refused(self, client, inbox, tmp_path):
        outside = tmp_path / "outside"
        outside.mkdir()
        inbox.mkdir(parents=True)
        os.symlink(outside, inbox / "dice")

        response = upload(client, [("cv.txt", PRIYA)], source="dice")

        assert response.status_code == 422
        assert list(outside.iterdir()) == []

    def test_helpers(self):
        assert display_name("C:\\Users\\me\\Jane CV.pdf") == "Jane CV.pdf"
        assert display_name("") == "unnamed"
        assert stored_name("../../x y.pdf", "a" * 64, ".pdf") == "aaaaaaaaaaaa_x_y.pdf"
        assert stored_name("....pdf", "b" * 64, ".pdf") == "bbbbbbbbbbbb_resume.pdf"


class TestMultipartParsing:
    def test_fields_files_and_binary_content(self):
        import httpx

        payload = bytes(range(256)) * 50 + b"\r\n--boundary-lookalike\r\n"
        request = httpx.Request(
            "POST",
            "http://x/",
            data={"source": "dice"},
            files=[("files", ("cv.pdf", payload, "application/pdf"))],
        )
        fields, files = parse_multipart_form(request.headers["content-type"], request.read())

        assert fields == {"source": ["dice"]}
        assert files == [UploadedFile(file_name="cv.pdf", data=payload)]

    def test_service_level_save(self, tmp_path):
        result = save_to_inbox([UploadedFile("cv.txt", PRIYA)], "email", inbox_dir=tmp_path)
        assert result.saved == [{"fileName": "cv.txt", "sha256": sha(PRIYA)}]
        assert (tmp_path / "email" / f"{sha(PRIYA)[:12]}_cv.txt").read_bytes() == PRIYA
