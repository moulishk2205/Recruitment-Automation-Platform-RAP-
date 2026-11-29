# RAP AI Service

The specialised AI layer of the **Recruitment Automation Platform** — a US IT
staffing operating system.

This service is a *component of RAP*, not a standalone application. It is called
by the RAP NestJS backend over HTTP and returns versioned, auditable
**recommendations**. It holds no database, makes no hiring decisions, and sends
nothing to candidates.

```
┌──────────────┐     ┌──────────────┐     ┌──────────────┐     ┌───────────┐
│   FRONTEND   │ ──> │   BACKEND    │ ──> │  AI SERVICE  │ ──> │ PROVIDERS │
│ Recruiter UI │     │ API/RBAC/DB  │     │  (this repo) │     │  LLM etc. │
└──────────────┘     └──────────────┘     └──────────────┘     └───────────┘
                      system of record     recommendations
```

📄 **[docs/INTEGRATION.md](docs/INTEGRATION.md)** — the backend ↔ AI contract.
Read this first if you work on either side of the boundary.

---

## Quick start

```bash
python3.12 -m venv .venv
.venv/bin/pip install -r requirements.txt -r requirements-dev.txt
cp .env.example .env      # then set GOOGLE_API_KEY
```

Run the service:

```bash
.venv/bin/python -m uvicorn api.app:app --host 0.0.0.0 --port 8000
```

Interactive API docs: <http://localhost:8000/docs>

### Running the whole platform

Three processes. The AI service and backend share one secret, in both
directions.

```bash
# 1. AI service (this repo)
AI_SERVICE_API_KEY=shared-secret \
  .venv/bin/python -m uvicorn api.app:app --port 8000

# 2. Backend
cd ../RAP_Backend
AI_SERVICE_BASE_URL=http://127.0.0.1:8000 \
AI_SERVICE_API_KEY=shared-secret \
BACKEND_PUBLIC_URL=http://127.0.0.1:4000 \
  npm run start:dev

# 3. Frontend
cd ../RAP_frontend
npm run dev
```

`BACKEND_PUBLIC_URL` is how the AI service reaches the backend to deliver job
results. Without it the run still works, but the backend must poll instead of
being pushed to.

### The closed loop

```
Recruiter clicks "Run AI Sourcing"
  POST /api/v1/sourcing/requirements/:id/start
    -> AiJob created (RUNNING), full requirement context dispatched
    -> POST {AI}/v1/sourcing-jobs  (202)
    -> sourcing -> compliance -> matching -> ranking
    -> POST /api/v1/ai/jobs/:id/callback   (authenticated, idempotent)
    -> AiJob SUCCEEDED, output = ranked candidates + coverage
  UI polls GET /sourcing/requirements/:id/status and renders the real state
```

Verified end to end: job reaches `SUCCEEDED` with ranked candidates and an
honest coverage note when a provider is unavailable. A replayed callback returns
409 and changes nothing.

Run the tests — **no API key or network required**:

```bash
.venv/bin/python -m pytest -q
```

---

## What it does

| Capability | How | Deterministic |
| --- | --- | --- |
| Requirement extraction | Gemini + strict schema | No |
| Boolean search generation | Rule-based string building | **Yes** |
| Resume parsing | Gemini + strict schema | No |
| Add from URL (`v1/import-urls`) | Polite fetch (robots.txt) + MarkItDown + resume parse, then the same scoring | Scoring: **Yes** |
| Upload resumes (`v1/resume-inbox`) | Validated, de-duplicated files into the resume inbox | **Yes** |
| Compliance risk (advisory) | Rule engine | **Yes** |
| Candidate matching | `MatchingCalculator` | **Yes** |
| Ranking | Compliance + matching, weighted | **Yes** |
| Communication drafting | Templates, optional LLM polish | Mostly |
| Analytics insights | Funnel arithmetic | **Yes** |

**Scores are computed, never generated.** The LLM extracts structure from
unstructured text and phrases explanations; it never sets a number. Identical
input always produces an identical score — a shortlist has to be reproducible
and explainable to the candidate it excludes.

---

## Design rules

These are not stylistic preferences; violating them breaks the platform's
integrity.

1. **Never fabricate.** Missing context returns `CONTEXT_REQUIRED` (422). A
   missing credential returns `LLM_NOT_CONFIGURED` (503). The service never
   invents a candidate, score, statistic or requirement to fill a response
   shape.
2. **Deterministic where it counts.** Matching, compliance scoring, boolean
   search and analytics are pure functions of their input.
3. **The backend owns the truth.** No database here, no duplicated auth, no
   second compliance gate. The authoritative compliance engine lives in
   `RAP_Backend/services/compliance`.
4. **No protected attributes.** Age, gender, race, religion, caste, ethnicity,
   disability, marital status and sexual orientation are never inputs to any
   score.
5. **Drafts, not sends.** Communication generation is separate from delivery.
   The backend sends; a human approves first outreach.
6. **Authorised, polite access only.** Official APIs, permitted exports, and
   public pages candidates published for recruiters (robots.txt honoured,
   honest User-Agent, low rate, cached). Never login automation, CAPTCHA
   solving, proxy rotation, fingerprint spoofing or other anti-bot evasion, and
   never LinkedIn, Indeed, Dice or Monster pages.

---

## Layout

```
api/          FastAPI layer — routes, wire contracts, auth, middleware
  contracts.py    Pydantic mirrors of the backend's TypeScript interfaces
  routes/         The eight endpoints the backend calls
core/         Deterministic logic and cross-cutting concerns
  enums.py        Domain vocabulary mirrored from the backend
  mapping.py      Backend DTO <-> internal schema translation
  boolean_search.py
  errors.py       Error taxonomy with stable codes
services/     One module per endpoint; composes agents + core
agents/       The reasoning: requirement, resume, compliance, matching, ranking,
              copilot, interview, communication, scheduling
providers/    Candidate sources behind one interface (internal, Hacker News
              "Who wants to be hired?", GitHub, resume inbox, and the
              credential-gated job-board / PDL adapters). No mock source:
              only real people are ever returned
shared/       Config, LLM client, schemas, logging, normalisers
scripts/      One-off live provider checks (read keys from env; PDL is billable)
tests/        Runs with no key and no network
docs/         INTEGRATION.md — the backend contract; SOURCING.md — providers
```

---

## Configuration

Every setting is environment-driven; see [`.env.example`](.env.example).

| Variable | Purpose |
| --- | --- |
| `GOOGLE_API_KEY` | Gemini credential. Absent → LLM endpoints return 503 |
| `MODEL_NAME` | Default `gemini-2.5-flash` |
| `AI_SERVICE_API_KEY` | Inbound bearer token. **Must match the backend's** |
| `SOURCING_ENABLED_PROVIDERS` | Default `internal,hacker_news,github,resume_inbox`; add `pdl` (billable) explicitly |
| `SOURCING_USER_AGENT` | Honest User-Agent for public sources. Default `RAP-Sourcing/1.0 (+personal recruiting research)` |
| `HN_THREADS` / `HN_CACHE_TTL_HOURS` | Hacker News threads searched (default 6) and page-cache lifetime (default 6) |
| `WEB_IMPORT_URL_TIMEOUT_SECONDS` / `WEB_IMPORT_BUDGET_SECONDS` | Recruiter URL import: per-page fetch timeout (default 15) and whole-import budget (default 50, inside the backend's 60s) |
| `RESUME_INBOX_DIR` | Resume inbox folder (default `data/resume_inbox`); `POST /v1/resume-inbox` uploads land here |
| `GITHUB_TOKEN` | Optional; raises GitHub's rate limit. `GITHUB_MAX_PROFILES` caps profiles (15 / 50 with token) |
| `PDL_API_KEY` | Broad US candidates via People Data Labs. Absent → `REQUIRES_CREDENTIALS` |
| `PROXYCURL_API_KEY` | Proxycurl **shut down on 2025-07-04**; adapter kept for reference only |
| `LOG_JSON` | `true` for structured logs in production |

### Security

- `.env` is git-ignored and is **not** tracked in this repository (verified).
- If a `.env` containing a real key has ever been shared in a ZIP or archive,
  **treat that key as exposed and rotate it** — `.gitignore` does not apply to
  archives.
- Logs redact credential-shaped strings and never contain prompts, resumes or
  candidate PII.

---

## Testing

```bash
.venv/bin/python -m pytest -q                    # full suite, no key needed
.venv/bin/python -m pytest --cov=. --cov-report=term-missing
RAP_LIVE_LLM_TESTS=1 .venv/bin/python -m pytest -m live_llm   # opt-in, billed
```

A `conftest.py` fixture strips `GOOGLE_API_KEY` for every test, so a populated
`.env` cannot silently turn the suite into a slow, billed, non-deterministic run
against the live API.

---

## Requirements

Python **3.12** (3.10 at minimum). Crawlee, Scrapling and MarkItDown, which the
public-source and resume-inbox sourcing use, all require 3.10+, so the service
no longer runs on 3.9. See [docs/SOURCING.md](docs/SOURCING.md) for the sources
and their access rules.
