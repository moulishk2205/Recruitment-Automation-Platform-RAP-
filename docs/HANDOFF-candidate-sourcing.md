# RAP — Candidate Sourcing & Write-Back: Change Handoff

**Scope:** candidate-profile sourcing across US job portals + landing the results in the
recruiter's requirement view. Spans two services: **`rap-ai-agents`** (Python) and
**`RAP_Backend`** (NestJS). Frontend untouched.

> Earlier work (PostgreSQL + Prisma schema, all repositories wired, the `RAP_DB` package) was
> done in prior sessions and is separate from this changeset — see `RAP_Backend/docs/DATABASE.md`
> and `RAP_Backend/docs/CONTEXT_MEMORY.md`.

---

## TL;DR

**What works now (compliant, verified in-memory + type-checked):**
- Given a requirement (JD), the sourcing pipeline auto-searches candidate profiles from
  **LinkedIn (via Proxycurl)** and **broad US (via People Data Labs / PDL)**, dedupes, ranks, and
  now **persists the shortlist as `Candidate` rows scoped to the requirement** — so recruiters see
  them in the candidate list + pipeline.
- A new **scheduling agent** proposes an interview slot + drafts the invite (advisory; backend books).

**What still needs action (yours):**
- **Provider API keys** for Proxycurl + PDL (self-serve) to run live.
- A **live agents→backend callback round-trip** (needs both services running + Docker/Postgres up).
- **Dice / Monster / Indeed**: require *your company's* employer/partner **API** accounts — not
  scraping. Their adapters are unverified stubs until you have credentials.

**Boundary held throughout:** authorised access only. No scraping of gated resume databases, no
CAPTCHA/anti-bot evasion (this is also the codebase's own charter in `providers/base.py`).

---

## Changes — Agents service (`rap-ai-agents/`)

**Added**
- `providers/proxycurl_source.py` — `ProxycurlCandidateSource` (LinkedIn profiles via Proxycurl
  Person Search + enrich; contract docs-verified: `/api/v2/search/person/`, `enrich_profiles`,
  `Authorization: Bearer`).
- `providers/pdl_source.py` — `PdlCandidateSource` (broad **US-only** candidates via PDL
  `/v5/person/search`, header `X-Api-Key`, Elasticsearch query pinned to
  `location_country = "united states"`).
- `agents/scheduling_agent/agent.py` (+ `__init__.py`) — `SchedulingAgent`: proposes an interview
  slot (availability overlap → next business slot, weekend-aware, UTC) and drafts the invite.
- `scripts/check_proxycurl_live.py`, `scripts/check_pdl_live.py` — live-check scripts (read the key
  from env, never print it; billable; default to 3 results).
- Tests: `tests/test_proxycurl_source.py`, `tests/test_pdl_source.py`, `tests/test_scheduling_agent.py`.

**Changed**
- `providers/job_boards.py` — registered `PROXYCURL` and `PDL` in `EXTERNAL_PROVIDERS`.
- `api/routes/extensions.py` — added `POST /v1/schedule-interview`; enriched the sourcing job's
  ranked output (`_serialise_orchestration`) with `phone`, `linkedin`, `currentCompany`,
  `currentDesignation`, `workAuthorization` so the backend can persist real data.
- `.env.example` — added `PROXYCURL_API_KEY`, `PDL_API_KEY`, and provider-enable notes.

**Removed** (a job-*posting* scraper built earlier this session, then fully reverted per your
direction — JDs come from your email pipeline, not scraping): `core/job_postings.py`,
`core/job_ingestion.py`, `providers/job_posting_base.py`, `providers/job_posting_sources.py`,
`providers/job_posting_router.py`, `tests/test_job_ingestion.py`, and the `/v1/ingest-jobs` routes.

---

## Changes — Backend (`RAP_Backend/`)

**Added**
- `services/sourcing/src/ai-jobs/sourcing-candidate.writer.ts` — `SourcingCandidateWriter`: maps a
  SOURCING job's `rankedCandidates[]` → `Candidate` rows (scoped `requirementId`, `status NEW`,
  `matchScore` from the final score, skills, headline, linkedin, phone, work-auth). **Per-requirement
  dedup** (email/phone/linkedin), **idempotent** (stable synthetic placeholder email
  `sourced-<hash>@sourced.local` when none), **failure-isolated**.
- `services/sourcing/src/ai-jobs/sourcing-candidate.writer.spec.ts` — 6 tests.

**Changed**
- `services/sourcing/src/ai-jobs/ai-callback.service.ts` — on a terminal **SUCCEEDED** SOURCING job,
  calls the writer to persist candidates (try/catch so it never fails the callback); logs a
  `sourcedCandidates` count to audit.
- `services/sourcing/src/ai-jobs/ai-job.module.ts` — imports `CandidateModule`, provides the writer.
- `services/candidate/src/candidate.module.ts` — now **exports `CANDIDATE_REPOSITORY`** (so the writer
  can dedup per-requirement instead of `CandidateService.create`'s global-unique-email rule).

**Removed** (the matching job-posting backend feature, fully reverted): the whole
`apps/api/src/modules/job-ingestion/` module, the `ExternalJob`/`JobIngestionRun` Prisma models +
their migration, `docs/JOB_INGESTION.md`, and the `AppModule` wiring.

---

## How to run it (once keys are in place)

**1. Agents service `.env`:**
```bash
PROXYCURL_API_KEY=<your proxycurl key>     # LinkedIn
PDL_API_KEY=<your people-data-labs key>    # broad US
AI_SERVICE_API_KEY=<shared secret>         # MUST match the backend's AI_SERVICE_API_KEY
SOURCING_ENABLED_PROVIDERS=internal,proxycurl,pdl
```

**2. Start Postgres + backend + agents:**
```bash
# backend
docker compose up -d && npm run db:deploy && npm run db:seed && npm run start:dev
# agents (separate terminal)
uvicorn api.app:app --host 0.0.0.0 --port 8000
```

**3. Trigger sourcing for a requirement** (recruiter action / API):
`POST /api/v1/sourcing/requirements/:id/start` → agents search → callback → candidates appear under
that requirement.

**4. Optional live provider check** (billable):
```bash
python scripts/check_pdl_live.py "Senior Java Developer" "Dallas" 3
python scripts/check_proxycurl_live.py "Senior Java Developer" "Dallas" 3
```

---

## Verification status
- **Backend:** `tsc --noEmit` clean; **jest 19 suites / 111 tests** pass (in-memory, no DB needed).
- **Agents:** `py_compile` clean; standalone smoke checks pass — Proxycurl 16/16, PDL 21/21,
  scheduling 16/16, and an **end-to-end pipeline** run (Proxycurl + PDL → dedupe → rank → shortlist) 7/7.
- **Not yet exercised:** a real agents→backend HTTP callback writing to Postgres (needs keys + both
  services live + Docker up), and the live provider calls (need your keys).

---

## Not done / notes
- **Dice / Monster / Indeed**: only via their **official employer/partner APIs** with your paid
  accounts — adapters are unverified stubs until you have credentials. Direct scraping is not viable
  (ToS/CFAA/PII) and won't be built.
- **Provenance-by-portal**: write-back sets `source = null` (the portal isn't carried to the ranked
  layer yet — small future enhancement).
- **Docker note:** this dev machine's Docker engine kept auto-stopping; if the app can't reach
  Postgres, relaunch Docker Desktop and `docker compose up -d`. Data persists in the `rap_pgdata` volume.
