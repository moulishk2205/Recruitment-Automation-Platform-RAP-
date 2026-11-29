"""
Resume inbox uploads — "Upload resumes" in the recruiter's UI.

Recruiters download resumes by hand from the job-board seats the team pays for
(Monster, Dice), receive them by email, or are sent them directly. This service
saves those files into the resume inbox folder, where the ``RESUME_INBOX``
provider (``providers/resume_inbox_source.py``) picks them up on the next
sourcing run. Nothing here contacts any job board.

    source=email    -> <inbox>/email/     EMAIL_INBOX  EMAIL_ATTACHMENT
    source=monster  -> <inbox>/monster/   MONSTER      MANUAL_UPLOAD
    source=dice     -> <inbox>/dice/      DICE         MANUAL_UPLOAD
    source=other    -> <inbox>/           DIRECT       MANUAL_UPLOAD

Rules
-----
* ``.pdf .docx .txt .md .html`` only, at most 10 MB each, 1–20 files per upload
  — the same limits the inbox provider reads with.
* File names are reduced to a safe basename; the stored name is
  ``<sha256[:12]>_<safe name>``, the convention ``scripts/fetch_inbox_resumes.py``
  already uses. Nothing is ever written outside the inbox folder.
* A file whose content (sha256) is already anywhere in the inbox is reported as
  a duplicate and not written again.

The multipart body is parsed with the standard library's ``email`` package, so
the service needs no extra dependency.
"""

from __future__ import annotations

import hashlib
import os
import re
import threading
import unicodedata
from dataclasses import dataclass, field
from email import policy
from email.parser import BytesParser
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Set, Tuple

from core.errors import ValidationFailedError
from providers.resume_inbox_source import (
    MAX_FILE_BYTES,
    SUPPORTED_EXTENSIONS,
    resolve_inbox_dir,
)
from shared.logger import get_logger

logger = get_logger(__name__)

#: Upload ``source`` -> inbox subfolder ("" is the inbox root, read as DIRECT).
UPLOAD_SOURCES: Dict[str, str] = {
    "email": "email",
    "monster": "monster",
    "dice": "dice",
    "other": "",
}
MAX_UPLOAD_FILES = 20
#: Whole request: twenty files at the cap, plus room for the multipart framing.
MAX_UPLOAD_REQUEST_BYTES = MAX_UPLOAD_FILES * MAX_FILE_BYTES + 1024 * 1024

#: Form field names that carry files ("files[]" is how some clients spell it).
_FILE_FIELDS = ("files", "files[]")

#: One save at a time per process, so two uploads of the same file cannot both
#: decide it is new.
_save_lock = threading.Lock()


@dataclass(frozen=True)
class UploadedFile:
    file_name: str
    data: bytes


@dataclass
class InboxUploadResult:
    saved: List[Dict[str, str]] = field(default_factory=list)
    duplicates: List[Dict[str, str]] = field(default_factory=list)
    rejected: List[Dict[str, str]] = field(default_factory=list)


# =============================================================================
# Multipart
# =============================================================================


def parse_multipart_form(
    content_type: str, body: bytes
) -> Tuple[Dict[str, List[str]], List[UploadedFile]]:
    """
    Split a ``multipart/form-data`` body into text fields and files.

    Raises ``ValidationFailedError`` when the body is not multipart form data.
    """
    if not (content_type or "").lower().startswith("multipart/form-data"):
        raise ValidationFailedError(
            "Send the resumes as multipart/form-data with a 'source' field and 'files'."
        )
    if "boundary=" not in content_type.lower():
        raise ValidationFailedError("The multipart body has no boundary.")

    header = f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode(
        "latin-1", errors="replace"
    )
    message = BytesParser(policy=policy.HTTP).parsebytes(header + body)
    if not message.is_multipart():
        raise ValidationFailedError("The multipart body could not be read.")

    fields: Dict[str, List[str]] = {}
    files: List[UploadedFile] = []
    for part in message.iter_parts():
        name = part.get_param("name", header="content-disposition")
        if not name:
            continue
        payload = part.get_payload(decode=True) or b""
        filename = part.get_filename()
        if filename is not None or name in _FILE_FIELDS:
            if name in _FILE_FIELDS:
                files.append(UploadedFile(file_name=_readable(filename or ""), data=payload))
            continue
        fields.setdefault(name, []).append(payload.decode("utf-8", errors="replace"))
    return fields, files


def _readable(name: str) -> str:
    # Raw UTF-8 in a header arrives surrogate-escaped; turn it back into text.
    try:
        return name.encode("utf-8", "surrogateescape").decode("utf-8", "replace")
    except UnicodeError:
        return name


# =============================================================================
# Saving
# =============================================================================


def upload_folder(source: Optional[str]) -> str:
    """The inbox subfolder for an upload ``source``; raises on anything unknown."""
    key = (source or "").strip().lower()
    if key not in UPLOAD_SOURCES:
        raise ValidationFailedError(
            f"'source' must be one of: {', '.join(UPLOAD_SOURCES)}.",
            details={"field": "source"},
        )
    return UPLOAD_SOURCES[key]


def display_name(original: str) -> str:
    """The uploaded file's own name, without any path: what the recruiter sees."""
    base = re.split(r"[\\/]", original or "")[-1]
    base = "".join(ch for ch in base if unicodedata.category(ch)[0] != "C").strip()
    return base[:255] or "unnamed"


def stored_name(original: str, sha: str, extension: str) -> str:
    """``<sha256[:12]>_<safe stem><ext>`` — no separators, no leading dot, ASCII only."""
    stem = Path(display_name(original)).stem
    stem = unicodedata.normalize("NFKD", stem).encode("ascii", "ignore").decode("ascii")
    stem = re.sub(r"[^A-Za-z0-9._-]+", "_", stem).strip("._-")
    return f"{sha[:12]}_{stem[:80] or 'resume'}{extension}"


def save_to_inbox(
    files: Sequence[UploadedFile],
    source: str,
    inbox_dir: Optional[os.PathLike] = None,
) -> InboxUploadResult:
    """
    Save resume files into the inbox subfolder for ``source``.

    Returns, per file, saved / duplicate / rejected (with a reason). Raises
    ``ValidationFailedError`` for a bad ``source`` or a file count outside 1–20.
    """
    folder = upload_folder(source)
    if not files:
        raise ValidationFailedError("Attach at least one resume in 'files'.")
    if len(files) > MAX_UPLOAD_FILES:
        raise ValidationFailedError(
            f"At most {MAX_UPLOAD_FILES} files per upload; {len(files)} were sent."
        )

    root = resolve_inbox_dir(inbox_dir)
    result = InboxUploadResult()

    with _save_lock:
        root.mkdir(parents=True, exist_ok=True)
        root_real = root.resolve()
        target_dir = (root / folder) if folder else root
        target_dir.mkdir(parents=True, exist_ok=True)
        target_real = target_dir.resolve()
        if target_real != root_real and root_real not in target_real.parents:
            # A subfolder that is a symlink out of the inbox is never written to.
            raise ValidationFailedError(
                "The resume inbox folder for this source is outside the inbox; refusing to write."
            )

        known = _inbox_hashes(root)

        for upload in files:
            name = display_name(upload.file_name)
            reason = _reject_reason(name, upload.data)
            if reason:
                result.rejected.append({"fileName": name, "reason": reason})
                continue

            sha = hashlib.sha256(upload.data).hexdigest()
            if sha in known:
                result.duplicates.append({"fileName": name, "sha256": sha})
                continue

            target = target_real / stored_name(name, sha, Path(name).suffix.lower())
            if target.parent != target_real:  # belt and braces: the name has no separators
                result.rejected.append({"fileName": name, "reason": "unsafe file name"})
                continue
            try:
                _write_new(target, upload.data)
            except FileExistsError:
                result.duplicates.append({"fileName": name, "sha256": sha})
                continue
            except OSError as exc:
                result.rejected.append(
                    {"fileName": name, "reason": f"could not be saved ({type(exc).__name__})"}
                )
                continue

            known.add(sha)
            result.saved.append({"fileName": name, "sha256": sha})

    logger.info(
        "resume inbox upload",
        extra={
            # Counts and folder only: file names often carry a person's name.
            "folder": folder or ".",
            "saved": len(result.saved),
            "duplicates": len(result.duplicates),
            "rejected": len(result.rejected),
        },
    )
    return result


def _reject_reason(name: str, data: bytes) -> Optional[str]:
    extension = Path(name).suffix.lower()
    if extension not in SUPPORTED_EXTENSIONS:
        return (
            f"unsupported file type '{extension or '(none)'}' "
            f"(accepted: {', '.join(SUPPORTED_EXTENSIONS)})"
        )
    if name.startswith("~$"):
        return "office lock file, not a resume"
    if not data:
        return "empty file"
    if len(data) > MAX_FILE_BYTES:
        return f"larger than {MAX_FILE_BYTES // (1024 * 1024)} MB"
    return None


def _inbox_hashes(root: Path) -> Set[str]:
    """sha256 of every resume-sized regular file already in the inbox."""
    hashes: Set[str] = set()
    for folder, dirs, names in os.walk(root, followlinks=False):
        dirs[:] = [d for d in dirs if not d.startswith(".")]
        for name in names:
            if name.startswith("."):
                continue
            path = Path(folder) / name
            try:
                if path.is_symlink() or not path.is_file() or path.stat().st_size > MAX_FILE_BYTES:
                    continue
                hashes.add(hashlib.sha256(path.read_bytes()).hexdigest())
            except OSError:
                continue
    return hashes


def _write_new(target: Path, data: bytes) -> None:
    """
    Write ``target`` only if it does not exist, never leaving a partial file.

    The bytes go to a hidden temporary file first (the inbox reader ignores
    dotfiles), then are linked into place, which fails if the name is taken.
    """
    temporary = target.with_name(f".{target.name}.part")
    with open(temporary, "wb") as handle:
        handle.write(data)
    try:
        try:
            os.link(temporary, target)
        except FileExistsError:
            raise
        except OSError:
            # A filesystem without hard links: check, then move into place
            # (callers hold _save_lock, so nothing races the check here).
            if target.exists():
                raise FileExistsError(str(target)) from None
            os.replace(temporary, target)
    finally:
        try:
            os.unlink(temporary)
        except OSError:
            pass
