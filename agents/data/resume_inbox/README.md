# Resume inbox

Drop resume files here and the `RESUME_INBOX` sourcing provider
(`providers/resume_inbox_source.py`) reads them on every sourcing run.

**These files are never committed.** Everything in this folder except this
README and the `.gitkeep` placeholders is git-ignored, because resumes are
personal data. The parsed cache (`data/cache/resume_inbox/`) is ignored too.

## Where to put a file

The subfolder records how the resume reached you. It becomes the candidate's
`source` and provenance `method`, so put each file where it actually came from:

| Folder | Source | Method | Use for |
| --- | --- | --- | --- |
| `email/` | `EMAIL_INBOX` | `EMAIL_ATTACHMENT` | Attachments pulled by `scripts/fetch_inbox_resumes.py` |
| `monster/` | `MONSTER` | `MANUAL_UPLOAD` | Resumes you downloaded yourself from your Monster account |
| `dice/` | `DICE` | `MANUAL_UPLOAD` | Resumes you downloaded yourself from your Dice account |
| this folder, or any other subfolder | `DIRECT` | `MANUAL_UPLOAD` | Resumes sent to you directly |

Nothing in RAP visits Monster, Dice or LinkedIn. The `monster/` and `dice/`
folders are only for files a recruiter downloaded by hand under their own seat.

Recruiters can also add files from the app: **Upload resumes** in a
requirement's workspace (`POST /v1/resume-inbox`, `source` = `email`,
`monster`, `dice` or `other`) saves them into the matching folder above as
`<sha256[:12]>_<name>`, skipping any file whose content is already here.

## Supported files

`.pdf`, `.docx`, `.txt`, `.md`, `.html`. Anything else is skipped and the reason
is logged. Scanned PDFs with no text layer are skipped (run OCR first). Files
over 10 MB are skipped.

## What happens to a file

1. It is converted to text with MarkItDown.
2. The text is parsed by the same Gemini resume parser the `/v1/parse-resume`
   endpoint uses. The result is cached by the file's sha256, so each file costs
   one LLM call, ever.
3. Without a `GOOGLE_API_KEY` (or if Gemini fails) only email, phone and
   LinkedIn/GitHub URLs are extracted, the name stays empty, and the candidate
   is marked `parse_quality: "fallback"`.

A different folder can be used with `RESUME_INBOX_DIR`. See
`docs/PROVENANCE_AND_INBOX.md` for the full picture.
