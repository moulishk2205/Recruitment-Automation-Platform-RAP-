"""
Pull resume attachments from a mailbox into the resume inbox — read-only.

    # from rap-ai-agents/
    #   bash:        IMAP_HOST=imap.gmail.com IMAP_USER=recruiting@yourco.com \
    #                IMAP_PASSWORD='<app password>' .venv/bin/python scripts/fetch_inbox_resumes.py
    #   PowerShell:  $env:IMAP_HOST="imap.gmail.com"; $env:IMAP_USER="..."; $env:IMAP_PASSWORD="..."
    #                .venv\\Scripts\\python scripts/fetch_inbox_resumes.py
    # optional args:  --dry-run   --since-days 7   --folder "Resumes"

Environment
    IMAP_HOST         required  e.g. imap.gmail.com, outlook.office365.com
    IMAP_USER         required  the mailbox login
    IMAP_PASSWORD     required  use an app password; never printed or logged
    IMAP_FOLDER       optional  default INBOX
    IMAP_SINCE_DAYS   optional  default 30
    RESUME_INBOX_DIR  optional  default <repo>/data/resume_inbox; files land in its email/

What it does
    Opens the folder READ-ONLY (IMAP EXAMINE) and fetches messages with
    mark_seen=False, so nothing on the server changes: no message is marked
    read, flagged, moved or deleted. PDF and DOCX attachments are saved to
    ``<inbox>/email/`` named ``<sha256[:12]>_<original name>``; an attachment
    whose content is already there (by sha256) is not saved twice.

    The next sourcing run picks the files up through the RESUME_INBOX provider,
    with source EMAIL_INBOX and method EMAIL_ATTACHMENT.

Saved resumes are personal data. The inbox folder is git-ignored; keep it that
way.
"""

from __future__ import annotations

import argparse
import hashlib
import os
import re
import sys
from datetime import date, timedelta
from pathlib import Path
from typing import Any, Dict, Iterable, Optional, Set

REPO_ROOT = Path(__file__).resolve().parent.parent

#: Attachment types worth saving, by extension and by declared content type.
RESUME_EXTENSIONS = (".pdf", ".docx")
RESUME_CONTENT_TYPES = {
    "application/pdf": ".pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
}
MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024


def email_inbox_dir() -> Path:
    """``<RESUME_INBOX_DIR or data/resume_inbox>/email`` — where attachments land."""
    base = (os.getenv("RESUME_INBOX_DIR") or "").strip()
    root = Path(base).expanduser() if base else REPO_ROOT / "data" / "resume_inbox"
    return root / "email"


def existing_hashes(dest: Path) -> Set[str]:
    """sha256 of every file already in ``dest``, so re-runs save nothing twice."""
    hashes: Set[str] = set()
    if dest.is_dir():
        for path in dest.iterdir():
            if path.is_file() and not path.name.startswith("."):
                hashes.add(hashlib.sha256(path.read_bytes()).hexdigest())
    return hashes


def resume_extension(filename: Optional[str], content_type: Optional[str]) -> Optional[str]:
    """``.pdf`` / ``.docx`` when the attachment is a resume format, else None."""
    suffix = Path(filename or "").suffix.lower()
    if suffix in RESUME_EXTENSIONS:
        return suffix
    return RESUME_CONTENT_TYPES.get((content_type or "").split(";")[0].strip().lower())


def safe_filename(original: Optional[str], sha: str, extension: str) -> str:
    """A filesystem-safe name that keeps the original for the recruiter's eye."""
    stem = re.sub(r"[^A-Za-z0-9._-]+", "_", Path(original or "").stem).strip("._")
    return f"{sha[:12]}_{stem[:80] or 'attachment'}{extension}"


def save_attachments(
    messages: Iterable[Any], dest: Path, dry_run: bool = False
) -> Dict[str, int]:
    """
    Save resume attachments from ``messages`` into ``dest``.

    ``messages`` are imap_tools ``MailMessage`` objects (anything with an
    ``attachments`` list of objects carrying ``filename``, ``content_type`` and
    ``payload``). Only reads them.
    """
    counts = {"messages": 0, "attachments": 0, "saved": 0, "duplicates": 0, "ignored": 0}
    known = existing_hashes(dest)

    for message in messages:
        counts["messages"] += 1
        for attachment in getattr(message, "attachments", None) or []:
            counts["attachments"] += 1
            payload = attachment.payload or b""
            extension = resume_extension(attachment.filename, attachment.content_type)

            if not extension or not payload or len(payload) > MAX_ATTACHMENT_BYTES:
                counts["ignored"] += 1
                continue

            sha = hashlib.sha256(payload).hexdigest()
            if sha in known:
                counts["duplicates"] += 1
                continue
            known.add(sha)

            if not dry_run:
                dest.mkdir(parents=True, exist_ok=True)
                (dest / safe_filename(attachment.filename, sha, extension)).write_bytes(payload)
            counts["saved"] += 1

    return counts


def fetch(
    host: str,
    user: str,
    password: str,
    folder: str,
    since_days: int,
    dest: Path,
    dry_run: bool = False,
) -> Dict[str, int]:
    """Read ``folder`` on ``host`` without changing it and save resume attachments."""
    from imap_tools import AND, MailBox

    since = date.today() - timedelta(days=since_days)

    with MailBox(host).login(user, password, initial_folder=None) as mailbox:
        # EXAMINE rather than SELECT: the server itself refuses flag changes.
        mailbox.folder.set(folder, readonly=True)
        messages = mailbox.fetch(AND(date_gte=since), mark_seen=False)
        return save_attachments(messages, dest, dry_run=dry_run)


def main(argv: Optional[list] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Read-only pull of PDF/DOCX resume attachments into the resume inbox."
    )
    parser.add_argument("--folder", default=os.getenv("IMAP_FOLDER") or "INBOX")
    since_env = (os.getenv("IMAP_SINCE_DAYS") or "").strip()
    parser.add_argument(
        "--since-days", type=int, default=int(since_env) if since_env.isdigit() else 30
    )
    parser.add_argument(
        "--dry-run", action="store_true", help="Count what would be saved; write nothing."
    )
    args = parser.parse_args(argv)

    host = (os.getenv("IMAP_HOST") or "").strip()
    user = (os.getenv("IMAP_USER") or "").strip()
    password = os.getenv("IMAP_PASSWORD") or ""
    if not (host and user and password):
        print("IMAP_HOST, IMAP_USER and IMAP_PASSWORD must be set (see this file's docstring).")
        return 2

    dest = email_inbox_dir()
    print(
        f"Reading {args.folder!r} on {host} (read-only), last {args.since_days} day(s) "
        f"-> {dest}{' [dry run]' if args.dry_run else ''}"
    )

    try:
        counts = fetch(host, user, password, args.folder, args.since_days, dest, args.dry_run)
    except Exception as exc:  # noqa: BLE001
        # Type only: a server message can echo the login back.
        print(
            f"IMAP fetch failed ({type(exc).__name__}). Check the host, the folder name "
            "and that IMAP access is enabled for this account."
        )
        return 1

    print(
        f"{counts['messages']} message(s), {counts['attachments']} attachment(s): "
        f"{counts['saved']} {'would be ' if args.dry_run else ''}saved, "
        f"{counts['duplicates']} already present, {counts['ignored']} not a PDF/DOCX resume."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
