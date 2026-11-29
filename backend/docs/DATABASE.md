# Database Integration

The RAP database is delivered by the database team as the **RAP_DB** package and
is the system of record for the platform. This document describes how the
backend consumes it.

## Ownership

| Concern | Owner |
| --- | --- |
| Schema, migrations, seed | **RAP_DB** (database team) |
| Prisma client generation, repositories, queries | **RAP_Backend** |
| Business rules, DTOs, RBAC | **RAP_Backend** |
| AI reasoning | **rap-ai-agents** |

`RAP_DB/prisma/schema.prisma` is the single source of truth. This repo **never**
edits it: `scripts/sync-prisma-schema.js` copies it to `prisma/schema.prisma`
(git-ignored, banner-marked generated) purely so a client can be generated here.
Run `npm run db:generate` after any schema change from the database team; the
build then fails wherever the backend disagrees, rather than drifting silently.

## Startup

```bash
# 1. Database
cd RAP_DB
cp .env.example .env
docker compose up -d          # Postgres 16 on :5433
npm install
npm run db:deploy             # apply migrations
npm run db:seed               # bootstrap login accounts only (no business data)

# 2. Backend
cd ../RAP_Backend
npm run db:generate           # sync schema + generate client
PERSISTENCE_DRIVER=prisma \
DATABASE_URL=postgresql://rap:rap@localhost:5433/rap?schema=public \
BACKEND_PUBLIC_URL=http://localhost:4000 \
AI_SERVICE_BASE_URL=http://localhost:8000 \
AI_SERVICE_API_KEY=<shared secret> \
  npm run start:dev

# 3. AI service
cd ../rap-ai-agents
AI_SERVICE_API_KEY=<same secret> \
  .venv/bin/python -m uvicorn api.app:app --port 8000

# 4. Frontend
cd ../RAP_frontend && npm run dev
```

## Adapter selection

`PERSISTENCE_DRIVER` finally selects an adapter. It was previously parsed into
config and shown on `/health/ready`, but no provider read it — every repository
token was hard-bound to its in-memory adapter, so `prisma` changed a string on a
health probe and nothing else.

```ts
// each domain module
repositoryProvider(CANDIDATE_REPOSITORY, InMemoryCandidateRepository, PrismaCandidateRepository)
```

Selection lives in the domain module because a module-local provider takes
precedence over a global one in Nest; binding in the global persistence module
would be silently overridden.

`PERSISTENCE_DRIVER=prisma` with no `DATABASE_URL` throws at startup. Falling
back silently would leave a deployment believing it is durable while every write
lands in a `Map`.

Two rules keep "no database available" a supported state rather than a crash:

- **`NODE_ENV=test` always means in-memory**, whatever a developer's local
  `.env` says. The suite is written to need no database; binding it to Postgres
  because someone had `PERSISTENCE_DRIVER=prisma` set would fail the tests for a
  reason unrelated to the code under test.
- **`PrismaService` connects only under `prisma`.** It is provided globally so it
  can be injected anywhere, which means its lifecycle hooks run even when every
  repository token is bound to an in-memory adapter. Connecting unconditionally
  made a live Postgres mandatory just to boot the app.

### Database-backed

**All 28 domain repositories.** Every repository interface with a table in
RAP_DB resolves to a Prisma implementation under `PERSISTENCE_DRIVER=prisma`:

| Domain | Repositories |
| --- | --- |
| Identity | User, RecruiterProfile, EmployerProfile |
| Recruitment | Requirement, Candidate, Submission, PipelineEntry, Interview, Offer, Placement |
| AI | AiJob, AISourcingJob, Prompt, SourcingRequest |
| Platform | AuditLog, Notification (+ preferences, deliveries, reminders), Document, Message |
| Commercial | Account, Vendor, Billing (invoices + subscriptions) |
| Operations | SlaPolicy, SlaBreach, Escalation, Team, ExportJob |
| Support | Ticket, KbArticle |

### Intentionally NOT database-backed

**`REFRESH_TOKEN_STORE`** — one repository, and the omission is deliberate.

RAP_DB has no refresh-token table and should not have one: these records are
short-lived, write-heavy (every refresh rotates one) and must expire on their
own. Postgres is the wrong store — a row write per refresh per user, plus a
sweeper to delete them. The correct backing is Redis with a TTL, which is
infrastructure the database team owns.

Consequence, stated plainly: a backend restart invalidates outstanding refresh
tokens and users sign in again. Sessions are lost; no business data is.

This is logged at startup, so the state is visible rather than assumed.

## Candidate lifecycle

```
Provider adapter (authorised API)
  -> normalise + deduplicate            (AI service)
  -> AiJob.output.rankedCandidates      (persisted Json)
  -> POST /ai/jobs/:id/callback
  -> CandidateIngestionService
  -> Candidate rows in Postgres
```

Only a **SOURCING** job triggers this. Other agents also report
`rankedCandidates` — MATCHING re-scores a requirement's existing shortlist — and
those are people already in the table; ingesting them would let a scoring run
silently edit records it was never asked to change.

Ingestion deduplicates within the requirement on **strong identifiers only** —
email, phone, LinkedIn URL, the page the person was found on (`sourceUrl`) and
their id on a source (`source` + `sourceCandidateId`, matched inside the
`provenance` Json with jsonb containment) — via `findDuplicateInRequirement`.
Re-running sourcing refreshes existing people instead of creating second copies,
and a person found again on a new source gains a `provenance` entry (union by
`source` + `sourceCandidateId`) rather than a second row. Name is never a merge
signal: merging two people who share a name attaches one person's contact
details to another's history. Case-insensitive matches escape `_` / `%` first —
Prisma compiles `equals` + `mode: 'insensitive'` to an unescaped `ILIKE`.

Many sourced profiles carry no email (Proxycurl, for one, keeps contact details
behind a separate reveal endpoint). `Candidate.email` is required, so those rows
get a **stable, obviously-synthetic placeholder** — `sourced-<hash>@sourced.local`,
derived from the requirement plus the person's strongest identifier (LinkedIn
URL, else source id, else `sourceUrl`, and only then name or handle). Stable is
the point: a random placeholder would make every re-run look like a new person
and quietly fill the requirement with duplicates. The real person stays
reachable through `linkedin` or `sourceUrl`.

A row that fails to map or persist is counted and skipped, not thrown: one
malformed candidate must not cost the recruiter the rest of the shortlist. The
callback records `sourcedCandidates` to audit, so a run that returned results
but wrote none is visible without reading the job payload.

**Provenance.** Each ranked candidate carries `source`, `sourceCandidateId`,
`sourceUrl`, `sourcedAt`, `handle`, `github` and `provenance[]` (one entry per
contributing source: `{ source, sourceCandidateId, sourceUrl, retrievedAt,
method, evidence }`). Ingestion stores `sourceUrl`, `sourcedAt` and
`provenance` (migration `20261014120000_add_candidate_provenance`), and the
candidate API returns them. `source` holds known `CandidateSource` values only
(now including `HACKER_NEWS`, `GITHUB`, `EMAIL_INBOX`); an unknown value is null
on the column and kept verbatim inside `provenance`. `linkedin` only ever holds
a linkedin.com URL — never an HN or GitHub page. With no real name, `firstName`
is the platform handle and `lastName` is empty; a later source that reports the
full name replaces it. `handle` and `github` have no columns: the handle is the
name fallback, and a GitHub profile URL (`github.com/<login>`) is an identity
key linking the person to their GitHub row.

**Synthetic candidates are never persisted.** The mock provider exists so the
pipeline runs without commercial credentials; writing its output into the
candidate table would put fabricated people in front of recruiters and into
analytics. Ingestion skips them — by `source = MOCK`, and by the reserved
`@example.com` / `.invalid` domains the mock uses — and logs the count.

## AiJob lifecycle

```
QUEUED -> RUNNING -> SUCCEEDED | FAILED | CANCELLED
```

All persisted, including `output`, `error`, `startedAt`, `finishedAt`,
`latencyMs`, `attempts` and `correlationId`. A result now survives a backend
restart and a callback can land on a replica that did not create the job.

### Idempotency

Two layers:

1. **Durable** — a job already in a terminal state is never reopened. This reads
   persisted status, so it holds after a restart and across processes.
2. **In-process** — an `idempotencyKey` map, a fast second line of defence.

A replayed callback returns **409** and changes nothing: no duplicate job state,
no duplicate candidate rows.

## Query notes

- Filtering, sorting and pagination run **in Postgres**. The in-memory adapters
  could load everything and filter in JS; against a real candidate table that is
  a full scan per keystroke of recruiter search.
- Sort columns are allow-listed — an arbitrary `sortBy` would be a Prisma error
  at best and an unindexed sort at worst.
- `Candidate` and `User` reads exclude soft-deleted rows (`deletedAt: null`).
- `AiJobRepository.all()` is capped at 10 000 rows; it feeds analytics and would
  otherwise scan an ever-growing table.
- Timestamps are `DateTime` in Postgres and ISO `string` everywhere in the
  domain and API. Conversion happens once, in `packages/persistence/src/mappers.ts`.

## Indexes relied upon

Already present in the DB team's schema:

| Table | Index | Used by |
| --- | --- | --- |
| Candidate | `requirementId` | requirement candidate list, Copilot context |
| Candidate | `email` | dedup, login-adjacent lookups |
| Candidate | `status`, `updatedAt` | filtered lists, default sort |
| Requirement | `status`, `reference` | list filters, REQ_ID lookup |
| AiJob | `entityType, entityId` | latest job for a requirement |
| AiJob | `status, queuedAt` | job lists, analytics |
| Submission | `candidateId`, `requirementId` | candidate history |

### One request for the database team

`DeliveryRecord.idempotencyKey` is declared `@@index`, not `@unique`. Delivery
records are the guard against sending a candidate the same message twice, and
without a unique constraint the repository must do find-then-write, which leaves
a narrow race under concurrent retries of the same send.

```prisma
model DeliveryRecord {
  idempotencyKey String @unique   // currently @@index
}
```

Everything works today; this closes the last gap. No other index changes are
requested.

## Not used

**Vector / embedding columns.** The schema has none, and none are needed:
matching is deterministic (alias + normaliser) precisely so a shortlist is
reproducible and explainable. Introducing embeddings would make scores
non-reproducible, which the compliance story depends on.


## Repository pattern

New Prisma repositories extend `PrismaRepositoryBase`, which owns the parts that
are identical everywhere and easy to get subtly wrong:

```ts
export class PrismaInterviewRepository
  extends PrismaRepositoryBase<Interview>
  implements InterviewRepository
{
  protected readonly dateFields = ['scheduledAt', 'createdAt', 'updatedAt'];
  protected readonly jsonFields = { feedback: null };
  // ...
}
```

Declaring the columns gets correct `DateTime` ↔ ISO conversion, Json defaults,
immutable-field stripping on update, and clamped pagination. Copying that per
repository is how one missed `toIso` sends a `Date` to the frontend, where the
Zod contract rejects it and the screen renders empty.

## Verified behaviour

With all three services running against Postgres:

- Login, requirements, candidates, sourcing, AiJob, callback, Copilot,
  interview intelligence, communication drafts and analytics all read/write
  PostgreSQL.
- A backend restart preserves AI job results, ranked candidates and scheduled
  interviews.
- Audit rows persist (`AUTH_LOGIN_SUCCESS`, `AI_RECOMMENDATION_GENERATED`,
  `INTERVIEW_SCHEDULED`, `NOTIFICATION_DISPATCH_REQUESTED`).
- A replayed AI callback returns 409 and creates no duplicate candidates.
- RBAC holds: an auditor cannot start sourcing (403).

### A timing constraint worth knowing

The AI service's per-attempt LLM timeout must stay **below** the backend's
`AI_SERVICE_TIMEOUT_MS` (15s). It previously defaulted to 30s with 3 retries, so
the backend abandoned the request before the AI service finished and the
recruiter saw a gateway timeout instead of the deterministic answer the service
already had. Interactive endpoints (Copilot, communication) now cap LLM
phrasing at 8s with a single attempt and fall back to the deterministic result.
