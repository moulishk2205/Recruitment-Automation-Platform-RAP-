# Provenance and the Resume Inbox

Every candidate RAP shows a recruiter says where it was found, on which page,
when, and how it was obtained. This document covers that provenance contract,
the resume inbox provider that reads resumes the team already holds, the
"Upload resumes" endpoint that fills it from the recruiter's UI, and the
optional read-only IMAP script that fills it from a mailbox.

Provider architecture and the other sources (Hacker News, GitHub, the internal
pool) are described in [`SOURCING.md`](SOURCING.md).

---

## 1. Provenance contract

### Source identifiers

| Identifier | Label | Notes |
| --- | --- | --- |
| `HACKER_NEWS` | Hacker News | Public "Who wants to be hired?" comments |
| `GITHUB` | GitHub | Official REST API |
| `EMAIL_INBOX` | Email inbox | Resume attachments pulled into `data/resume_inbox/email/` |
| `WEB` | Public web page | A page a recruiter imported with "Add from URL" (`POST /v1/import-urls`) |
| `LINKEDIN`, `DICE`, `MONSTER`, `INTERNAL`, `REFERRAL`, `DIRECT` | | Existing values |

A resume a recruiter downloaded by hand from Monster or Dice is `MONSTER` or
`DICE`. RAP itself never visits LinkedIn, Monster, Dice, Indeed, Glassdoor,
ZipRecruiter or CareerBuilder — not even when a recruiter pastes such a link
(`BLOCKED_DOMAIN`).

### Acquisition methods (`provenance[].method`)

| Method | Meaning |
| --- | --- |
| `PUBLIC_PAGE` | A public page — published by the candidate, or chosen by a recruiter (`WEB`) — fetched politely (robots.txt honoured, honest User-Agent, low rate) |
| `OFFICIAL_API` | A platform's official API (GitHub, including a GitHub profile a recruiter imported) |
| `EMAIL_ATTACHMENT` | An attachment from the team's own mailbox |
| `MANUAL_UPLOAD` | A file a recruiter put in the inbox |
| `INTERNAL_DB` | A candidate already in RAP's database, supplied by the backend |

### Sourcing job output (`AiJob.output.rankedCandidates[]`)

Each ranked candidate carries, in addition to the existing fields:

```jsonc
{
  "fullName": null,                 // real name or null. Never invented.
  "source": "HACKER_NEWS",          // primary source = provenance[0].source
  "sourceCandidateId": "41000001",  // HN comment id | GitHub login | file sha256[:16]
  "sourceUrl": "https://news.ycombinator.com/item?id=41000001",  // null for files
  "sourcedAt": "2026-10-14T09:00:00.000Z",  // when RAP retrieved it (UTC)
  "handle": "jdoe",                 // platform username; display fallback when no name
  "github": "https://github.com/jdoe",
  "linkedin": null,                 // ONLY a linkedin.com URL, otherwise null
  "provenance": [
    {
      "source": "HACKER_NEWS",
      "sourceCandidateId": "41000001",
      "sourceUrl": "https://news.ycombinator.com/item?id=41000001",
      "retrievedAt": "2026-10-14T09:00:00.000Z",
      "method": "PUBLIC_PAGE",
      "evidence": "Ask HN: Who wants to be hired? (October 2026), comment by jdoe"
    },
    {
      "source": "GITHUB",
      "sourceCandidateId": "jdoe",
      "sourceUrl": "https://github.com/jdoe",
      "retrievedAt": "2026-10-14T09:00:05.000Z",
      "method": "OFFICIAL_API",
      "evidence": "GitHub profile @jdoe via REST user search (location:Austin language:Python)"
    }
  ]
}
```

Rules:

- `provenance` has one entry per source that contributed after cross-source
  dedupe, in the order the providers returned them. It is never empty for a
  sourced candidate.
- `linkedin` holds a `linkedin.com` URL or `null` — never an HN, GitHub or other
  URL, which would mislabel where the candidate was found. The host is checked,
  not a substring.
- `fullName` is the real name a source gave, or `null`. Display the `handle`
  when there is no name; never synthesise one.
- `evidence` is a short note a recruiter can verify, e.g.
  `File jane_resume.pdf in resume inbox (monster/)`.

### Imported pages (`WEB`)

`POST /v1/import-urls` returns `rankedCandidates[]` in exactly the shape above
(the same serialiser), with:

```jsonc
{
  "source": "WEB",
  "sourceCandidateId": "3f1c0a9b2e7d4c11",   // sha256(normalised URL)[:16]
  "sourceUrl": "https://jane.example.com/resume",  // the URL as submitted
  "sourcedAt": "2026-10-14T09:00:00.000Z",          // when RAP fetched it
  "handle": null,                                    // a GitHub login for GitHub profiles
  "provenance": [
    {
      "source": "WEB",
      "sourceCandidateId": "3f1c0a9b2e7d4c11",
      "sourceUrl": "https://jane.example.com/resume",
      "retrievedAt": "2026-10-14T09:00:00.000Z",
      "method": "PUBLIC_PAGE",            // OFFICIAL_API for github.com/<login>
      "evidence": "Imported by a recruiter from jane.example.com"
    }
  ]
}
```

The normalised URL ignores scheme, `www.`, default port, fragment, trailing
slash and tracking parameters (`utm_*`, `fbclid`, ...), but keeps the path's
case and every other query parameter, so re-importing a page updates the same
candidate while two people's `?user=` pages never collide. A GitHub profile is
read through the REST API, so its method is `OFFICIAL_API` and its evidence
reads `Imported by a recruiter from github.com (GitHub REST API, @<login>)`.
Every URL that yields no candidate comes back in `skipped[]` with a `code`
(`BLOCKED_DOMAIN`, `ROBOTS_DISALLOWED`, `FETCH_FAILED`, `UNSUPPORTED_TYPE`,
`NOT_A_CANDIDATE`, `PARSE_FAILED`) and a reason; see
[`SOURCING.md`](SOURCING.md#recruiter-url-import--add-from-url-web).

### Database and backend → frontend

`Candidate` (RAP_DB `schema.prisma`) gains `sourceUrl String?`,
`sourcedAt DateTime?` and `provenance Json @default("[]")`. Candidate API
responses gain `sourceUrl` (string|null), `sourcedAt` (ISO string|null) and
`provenance` (the array above, `[]` when none).

### How provenance travels through this service

```
Provider -> SourcedCandidate
              source, source_candidate_id, profile_url (= sourceUrl), retrieved_at,
              source_metadata {method, evidence, handle, github, linkedin, portfolio}
   |
ingest() -> dedupe          core/dedup.py
              CandidateProvenance per contributing record, now with method + evidence;
              handle/github/linkedin/portfolio metadata survives a merge (first non-empty wins)
   |
to_resume_schema()          core/ingestion.py
              ResumeSchema.provenance (all sources), .handle, .github, .linkedin (host-checked)
   |
compliance -> matching -> ranking   (unchanged; the ResumeSchema rides along)
   |
_serialise_orchestration()  api/routes/extensions.py
              camelCase contract above
```

Previously provenance was dropped at the `to_resume_schema` step, so the ranked
output could not say where anyone came from.

`ResumeSchema.provenance` and `ResumeSchema.handle` are pipeline-only. They are
not in the resume prompt, and `ResumeParser` strips them from any LLM output, so
a model can never claim where a candidate came from.

### Deduplication notes

- Profile URLs are compared without scheme, `www`, fragment, trailing slash or
  tracking parameters, but **identifying query parameters (`id`) are kept**.
  Hacker News puts the item id in the query (`/item?id=N`); stripping it would
  have made every HN comment the same "profile" and merged strangers.
- The same `handle` on the same platform is the same account (one HN user's
  comments in two monthly threads merge, with both provenance entries). The
  same handle on two different platforms is **not** a merge signal.

---

## 2. Resume inbox provider (`RESUME_INBOX`)

`providers/resume_inbox_source.py` — `ResumeInboxSource`. No credentials needed;
always `configured`. An empty or missing folder returns no candidates.

### Folder layout

Default `data/resume_inbox/`, or set `RESUME_INBOX_DIR`.

| Subfolder | `source` | `method` |
| --- | --- | --- |
| `email/` | `EMAIL_INBOX` | `EMAIL_ATTACHMENT` |
| `monster/` | `MONSTER` | `MANUAL_UPLOAD` |
| `dice/` | `DICE` | `MANUAL_UPLOAD` |
| root, or any other subfolder | `DIRECT` | `MANUAL_UPLOAD` |

The first folder under the inbox decides (`monster/2026-10/x.pdf` is `MONSTER`).
The inbox's own `README.md`, dotfiles (`.gitkeep`) and Office lock files are
ignored.

**Resumes are personal data and are never committed**: everything under
`data/resume_inbox/` except its README and `.gitkeep` files is git-ignored, and
so is the parse cache under `data/cache/`.

### What happens to each file

1. **Filter.** `.pdf`, `.docx`, `.txt`, `.md`, `.html` only, up to 10 MB.
   Anything else is skipped with a logged reason (extension and reason only —
   file names often contain a person's name). `ResumeInboxSource.last_skipped`
   lists `(relative path, reason)` for the last run.
2. **Convert** to text with MarkItDown (`convert_local`, never a URL fetch). A
   file with no extractable text (a scanned PDF) is skipped; run OCR first.
3. **Parse** with the existing Gemini resume path
   (`services/resume_service.ResumeParsingService` → `ResumeAgent` /
   `RESUME_PROMPT` → `ResumeParser`). No second prompt exists.
4. **Cache** the parse at `data/cache/resume_inbox/<sha256>.json`, keyed by the
   file bytes. Re-runs cost no LLM calls; an edited file is a new hash and is
   re-parsed. A corrupt or old-version cache entry is re-parsed, not trusted.
5. **Fallback** when Gemini is unavailable (no `GOOGLE_API_KEY`, or the call
   fails): a deterministic extractor takes only the email, phone, LinkedIn
   `/in/` URL and GitHub profile URL (a link to a repository is not read as the
   candidate's account). It **never guesses a name**; skills and experience
   stay empty. These candidates carry `parse_quality: "fallback"` and a
   `fallback_reason`, and are **not cached**, so the next run with Gemini
   parses them properly. After the first LLM failure in a run, the remaining
   files go straight to the fallback rather than each paying for retries.

A record with neither a name nor an email is then rejected by ingestion as
having no identifying information — honestly dropped, not padded.

### The candidate it produces

| Field | Value |
| --- | --- |
| `source` | per subfolder (table above) |
| `source_candidate_id` | `sha256(file bytes)[:16]` |
| `profile_url` | `None` — a file has no page |
| `retrieved_at` | when this run read it |
| `resume_text` | the converted text |
| parsed fields | name, email, phone, location, company, title, experience, skills, education, certifications, notice period |
| `source_metadata` | `method`, `evidence` (`File <name> in resume inbox (<subfolder>/)`), `file_name`, `file_modified_at`, `parse_quality` (`llm` \| `fallback`), and `github` / `linkedin` / `portfolio` when found |

Results are ordered by skill overlap with the strategy (mandatory first, then
preferred; fallback records by mentions in the text, which never become
skills) and capped at `max_results_per_provider`. That is retrieval order only —
the deterministic matcher and ranker still score everyone.

### Timing

Parsing runs in a worker thread. A first run over many new files may outlast
the router's per-provider timeout; the provider is then reported as timed out
for that run, the worker keeps filling the cache, and later runs are fast.

The cache → Gemini → fallback step is `ResumeTextParser`, shared with the URL
import ("Add from URL"), which caches by the text's sha256 under
`data/cache/web_import/` instead.

---

## 2b. "Upload resumes" (`POST /v1/resume-inbox`)

`services/resume_inbox_service.py`, route in `api/routes/candidate_import.py`.
How a recruiter puts files in the inbox from the UI — including resumes they
downloaded from Monster or Dice under their own seat, which RAP never fetches
itself.

```
POST /v1/resume-inbox            multipart/form-data, bearer auth
  source = email | monster | dice | other
  files  = 1..20 files (.pdf .docx .txt .md .html), max 10 MB each

200 { "saved":      [ { "fileName": "jane_resume.pdf", "sha256": "..." } ],
      "duplicates": [ { "fileName": "copy.pdf",        "sha256": "..." } ],
      "rejected":   [ { "fileName": "photo.png", "reason": "unsupported file type '.png' (...)" } ] }
```

| `source` | Saved to | Read next run as |
| --- | --- | --- |
| `email` | `<inbox>/email/` | `EMAIL_INBOX` / `EMAIL_ATTACHMENT` |
| `monster` | `<inbox>/monster/` | `MONSTER` / `MANUAL_UPLOAD` |
| `dice` | `<inbox>/dice/` | `DICE` / `MANUAL_UPLOAD` |
| `other` | `<inbox>/` | `DIRECT` / `MANUAL_UPLOAD` |

- **Names.** `fileName` in the response is the uploaded name without any path.
  On disk the file is `<sha256[:12]>_<safe name><ext>` (ASCII letters, digits,
  `._-`), the IMAP script's convention. Path separators, `..`, control
  characters and absolute paths cannot place a file outside the inbox, and a
  subfolder that is a symlink out of the inbox is refused (422).
- **Duplicates.** A file whose sha256 matches any file already in the inbox
  (any subfolder), or an earlier file in the same upload, is listed in
  `duplicates` and not written again.
- **Rejected** (per file, the rest still save): unsupported extension, empty
  file, Office lock file (`~$...`), larger than 10 MB.
- **Whole-request errors**: unknown `source`, no files, more than 20 files, or
  a body that is not `multipart/form-data` → 422 `VALIDATION_FAILED`; a body
  over 201 MB → 413 `PAYLOAD_TOO_LARGE`.
- Files are written to a hidden temporary name and linked into place, so a
  sourcing run never reads a half-written file. Logs carry counts and the
  folder only — file names often contain a person's name.

The multipart body is parsed with the standard library's `email` package; the
service needs no `python-multipart`.

---

## 3. Pulling attachments from a mailbox (optional)

`scripts/fetch_inbox_resumes.py` saves PDF/DOCX attachments from one mailbox
folder into `data/resume_inbox/email/`.

```bash
# from rap-ai-agents/
IMAP_HOST=imap.gmail.com IMAP_USER=recruiting@yourco.com IMAP_PASSWORD='<app password>' \
  .venv/bin/python scripts/fetch_inbox_resumes.py --dry-run
```

| Variable | Default | |
| --- | --- | --- |
| `IMAP_HOST` | — | required |
| `IMAP_USER` | — | required |
| `IMAP_PASSWORD` | — | required; use an app password |
| `IMAP_FOLDER` | `INBOX` | or `--folder` |
| `IMAP_SINCE_DAYS` | `30` | or `--since-days` |
| `RESUME_INBOX_DIR` | `data/resume_inbox` | files land in its `email/` |

Guarantees:

- **Read-only.** The folder is opened with IMAP `EXAMINE` and messages are
  fetched with `mark_seen=False`. Nothing is marked read, flagged, moved or
  deleted.
- **No credential output.** The password is never printed or logged; on
  failure only the exception type is shown (a server message can echo the
  login back).
- **No duplicates.** Each attachment is named `<sha256[:12]>_<original name>`
  and skipped if a file with the same content is already in `email/`.
- `--dry-run` counts what would be saved and writes nothing.

The next sourcing run picks the files up as `EMAIL_INBOX` /
`EMAIL_ATTACHMENT`.

---

## 4. Tests

- `tests/test_resume_inbox_source.py` — subfolder → source mapping, sha-based
  ids, cache hit / changed file / corrupt entry, fallback (and that it is never
  cached and never invents a name), unsupported-file skips, ordering and cap,
  LLM output stripped of pipeline-only fields, and the IMAP script against fake
  messages and a fake mailbox (read-only open, `mark_seen=False`, no credential
  in output).
- `tests/test_resume_inbox_upload.py` — upload to each source folder and read
  back by `ResumeInboxSource` with the right provenance; sha256 duplicates
  (repeat upload, a file already elsewhere in the inbox, twice in one upload);
  rejected types / empty / lock / oversize files; bad source, file count,
  non-multipart and oversize requests; path traversal (`../`, `..\`,
  absolute, hidden, NUL) and a symlinked subfolder; bearer auth.
- `tests/test_web_import.py` — `POST /v1/import-urls` with an injected fetcher
  and scripted parser: provenance shape, same entry shape as a sourcing job,
  every skip code, blocked domains (all seven, subdomains, country domains,
  `lnkd.in`, lookalikes) never handed to the fetcher, GitHub profiles through
  a mock API, fallback without a name, the parse cache and the time budget; and
  the real Crawlee fetcher against a loopback server (robots.txt disallow never
  requested, honest User-Agent, redirects incl. into LinkedIn, size cap,
  private-address refusal with zero requests).
- `tests/test_provenance_flow.py` — provenance from providers through dedupe
  (including a two-source HN + GitHub merge), projection, ranking and
  `_serialise_orchestration`, plus the HTTP sourcing job for internal
  candidates.

No test touches the network or a live LLM.
