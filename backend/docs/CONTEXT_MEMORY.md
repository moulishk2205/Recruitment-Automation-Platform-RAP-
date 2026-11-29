# RAP Backend — CONTEXT MEMORY (read this first if context was lost)

This file is the durable memory for the ongoing backend work. If the chat context is
reset, read this end-to-end to reconstruct the full picture.

## Project
- **RAP = Recruitment Automation Platform** — enterprise US IT-staffing operating system.
- I own the **BACKEND ONLY** (NestJS API/BFF). Frontend (Next.js), AI agents (CrewAI), and
  database (Prisma/Postgres/Redis) are **other teams' repos**.
- **Project root (current):** `C:\Users\prane\Downloads\RAP_Backend\RAP_Backend`
  (the working dir `...\Downloads\RAP_Backend` contains this nested folder + `__MACOSX`).
- Toolchain: Node 24. `npx` shims don't resolve on this shell — invoke tools directly:
  - Typecheck: `node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit`
  - Tests: `node node_modules/jest/bin/jest.js --silent`
  - Run API: `npm run start:api` (ts-node; NOT tsx — esbuild strips decorator metadata).

## Hard constraints from the user (DO NOT violate)
1. **Backend only.** Never edit the frontend (`C:\Users\prane\Downloads\RAP_frontend`).
2. **No structure/architecture change.** Keep top-level `apps/ services/ packages/ tests/ docs/
   scripts/` + root files. New features are **nested inside existing service folders** or added as
   **app-level feature modules** in `apps/api/src/modules/` — never new top-level `services/*`.
3. **Keep it running standalone** (in-memory adapters; no Postgres/Redis/LLM required).
4. Create/refresh this context file as work proceeds.

## Architecture facts
- Monorepo, single root `package.json` + one `tsconfig` with `@rap/*` path aliases; everything
  typechecks/builds as one unit. NestJS 10.
- **Ports & adapters:** every repository is an interface + `Symbol` token + in-memory adapter.
  In-memory adapters start empty except the bootstrap login accounts — no demo/mock business
  data anywhere (owner decision, 2026-10-14). Prisma adapters swap in under
  `PERSISTENCE_DRIVER=prisma`. Do NOT change repository interfaces.
- **Frontend wire contract (must stay compatible):** raw DTOs (no envelope); **list endpoints return
  bare arrays** + pagination in `X-Total-Count/X-Page/X-Page-Size/X-Total-Pages` headers; flat error
  body `{statusCode, code, message, error, traceId, errors[]}`; JWT Bearer access + httpOnly rotating
  refresh cookie; global prefix `api/v1`. `/health` is unprefixed.
- Bootstrap login accounts (all password `Passw0rd!23`; same ids/hash as the RAP_DB seed):
  super.admin@, admin@, recruiter@, rm@, am@, support@, auditor@ (all `@spairotech.com`).
  There are no seeded employer/candidate users or records — create them via `POST /users`
  (+ a candidate record with the same email for the self-service portal). Tests build their
  own fixtures (`tests/e2e/fixtures.ts`).

## THIS SESSION'S WORK — implementing `13-backend-gap-analysis.md`
Deliberate deviations (to honor "don't touch frontend"): pagination stays **bare-array + headers**
(NOT the MD's `{items,...}` envelope, which needs a FE cutover); no live Postgres/Redis/LLM
(behind ports; Prisma schema provided as a doc for the DB team).

### DONE & VERIFIED (tsc clean; jest 99/99 green — see below)
**Tier 1 (correctness + security):**
- Empty-string query filter bug FIXED (the bug that broke every list page): new
  `apps/api/src/common/middleware/empty-query.middleware.ts`, applied in `app.module` before
  ValidationPipe. Strips `?status=&search=` so `@IsEnum` filters don't 400.
- D1: audit always emits `success: boolean` (`audit.service.ts`).
- D2: interviews `scope` (upcoming/today/past) + `mode` filter, separate from `status`.
- Search/sort already present on `PaginationQueryDto`; audit already had filters+pagination.
- S10 password policy: `packages/shared/src/validation/password.decorator.ts` `IsStrongPassword()`
  on `CreateUserDto`.
- S2 auth throttling: `@Throttle` on login/refresh/forgot/reset/mfa in auth controller;
  ThrottlerModule `skipIf: isTest`.
- S3 account lockout: `apps/api/src/modules/auth/login-attempt.service.ts` (5 fails → exp backoff).
- S4 MFA verify end-to-end: `mfa-challenge.service.ts`; login returns `mfaRequired`+challenge for
  `mfaEnabled` users (no seed user has it on → current FE unaffected); `/auth/mfa/verify` issues
  the session. `WithRefreshCookie.refreshToken` is now optional (undefined when MFA pending).

**Tier 2 (new portal endpoints, in-memory):**
- Shared: added `Role.RECRUITING_MANAGER`; permissions `sla:*`, `escalation:*`, `team:*`,
  `account:*`, `ai:*` (in `permissions.enum.ts`); granted in `packages/auth/.../role-permissions.ts`
  (ADMIN/SUPER_ADMIN get all; RESOURCE_MANAGER gets ops; ACCOUNT_MANAGER gets account:*; etc.).
- Operations (§5.3): `services/admin/src/operations/` → `/operations/sla-policies`(+POST/PATCH),
  `/operations/sla-breaches`, `/operations/workload`, `/operations/escalations`(+ack/resolve/create).
  Mounted at app level (OperationsModule).
- Recruiting Manager (§5.4): `services/admin/src/teams/` → `/teams`(+members+metrics),
  `/analytics/recruiters/:id/performance`, `/approvals/pending`. TeamsModule at app level.
- Account Manager (§5.5): entity in `services/employer/src/accounts/account.entities.ts`; app-level
  `apps/api/src/modules/accounts/` (composes employer+recruiter to avoid a cycle) → `/accounts`(+CRUD,
  requirements, submissions, metrics, contacts). Linked to requirements by `clientName`.
- Support (§5.6): extended `services/support` → PATCH ticket, reopen, internal comments, resolution,
  priority filter, `/support/metrics`. (KB already at `/support/kb`.)
- Candidate (§5.7): extended `apps/api/src/modules/candidate-portal/` → `/candidate/me/dashboard`,
  `/me/offers`, `/me/timeline` (self-scoped by email).
- Executive (§5.8): extended `services/analytics` → `/analytics/platform/overview`, `/platform/funnel`,
  `/organizations/:id`, `/revenue`, `/security`. (`/ai-usage` served by AI module.)
- AI (§5.9): `packages/integrations/src/ai/crewai.client.ts` (CrewAI dispatch port + stub);
  `services/sourcing/src/ai-jobs/` → `/ai/jobs`(+list/get/retry), `/ai/prompts`(+versions),
  `/analytics/ai-usage`. Never calls an LLM directly; degrades to QUEUED when agents unconfigured.
- Export (§5.10): `services/analytics/src/exports/` → `POST /exports`, `GET /exports/:id`,
  `/exports/:id/download` (async job model; sync generation in this tier).

### Tests
- Full suite currently green. New spec files this session: `tests/e2e/list-filters.e2e-spec.ts`
  (empty-string fix + interview scope), `tests/e2e/gap-endpoints.e2e-spec.ts` (all new endpoints),
  plus updated `auth.service.spec.ts` (lockout + MFA).

## REMAINING (not done — mostly DB/infra team, or explicitly deferred)
- **Persistence (F1):** Prisma/Postgres. Schema authored as a DELIVERABLE at
  `docs/persistence-schema.prisma` (NOT wired; no `@prisma/client` dep, no top-level `prisma/` folder —
  honors "no structure change"; DB team wires adapters behind the existing ports).
- **Async infra (F2/F3):** Redis/BullMQ, `@nestjs/schedule`, event bus — infra team.
- **Real transports:** SMTP/Twilio/S3/DocuSign/LinkedIn/Dice/Monster — behind provider ports.
- **S1 argon2, S5 field encryption, S6 tenant isolation, S7 audit hash-chain** — need infra/DB.
- **P4 metrics rollups, P8 observability (/metrics, OTel)** — infra.
- **Workflow-service (P7):** contracts only; wire Temporal or delete (kept as contracts).

## SESSION 3 — Recruiter Workflow v2 (Requirement-Centric) — DONE & VERIFIED
Spec: the revised recruiter workflow (requirement is the root aggregate; each REQ_ID owns an
isolated candidate workspace + AI sourcing). Backend-only; frontend already handles both id
formats (`lib/utils/req-id.ts` `toPublicReqId`) and associates client-side, so it does NOT break.
tsc clean · **jest 105/105** · endpoints 200 live.

- **REQ_ID → `RQ-YY-NNNNNNN`**: `packages/shared/src/util/ids.ts` `formatReqId/reqIdSequence`;
  `Requirement.reference` now holds it. Repo `nextReference()` (sequential per year, server-side) in
  `services/employer/.../adapters/in-memory-requirement.repository.ts`; `create()` uses it. (The demo
  seeds `RQ-26-0000001..6` were removed on 2026-10-14; numbering starts at 1 on an empty store.)
  `RequirementService.getEntityByReqId()` resolves by reference OR uuid; `getById` uses it so
  `GET /requirements/:id` accepts either form. `findByReference` added to repo.
- **Candidate ↔ requirement**: `Candidate` gained `requirementId` + `linkedin` (both nullable).
  Candidate repo: `findByRequirement`, `findDuplicateInRequirement` (email/phone/linkedin), `delete`,
  and a `requirementId` list filter. (Demo seed links removed 2026-10-14.) View exposes
  `requirementId`+`linkedin` (extra keys FE ignores). CandidateService gained
  `listForRequirement/createForRequirement(dedup)/getInRequirement/updateInRequirement/removeFromRequirement`.
- **AISourcingJob** (`services/sourcing/src/ai-sourcing/`): per-requirement job + status steps
  (Queued→…→Completed) + versioned history. `AISourcingService.start` dispatches the FULL JD context
  to agents via the CrewAI client; unconfigured → job stays QUEUED with an honest note (NO fake
  candidates). `AiSourcingModule` exported from `@rap/sourcing`.
- **Requirement-scoped API** (app-level `apps/api/src/modules/requirement-workspace/`, composes
  employer+candidate+sourcing — no services cycle; shares `requirements` base path, distinct routes):
  `GET/POST /requirements/:reqId/candidates`, `GET/PATCH/DELETE /requirements/:reqId/candidates/:id`,
  `POST /requirements/:reqId/ai-job` (Run AI Sourcing), `GET /requirements/:reqId/ai-job`,
  `GET /requirements/:reqId/ai-job/history`, `GET /requirements/:reqId/sourcing/status`.
  `:reqId` accepts the public RQ-id or uuid. Candidate data is isolated per requirement.
- New e2e: `tests/e2e/requirement-centric.e2e-spec.ts` (REQ_ID format, isolation, dedup, sourcing,
  sequential id). Existing generic `/candidates`, `/requirements` etc. all kept (current FE uses them).
- Minor remaining (polish, not blocking): richer audit `reqId` on requirement-created/candidate-added
  (sourcing + scoped-read already carry it); real agent callback to advance job → COMPLETED (needs
  the agents service).

## How to resume
1. `cd C:\Users\prane\Downloads\RAP_Backend\RAP_Backend`
2. Typecheck + test (commands above). All should be green.
3. Continue from REMAINING, respecting the hard constraints. Update this file as you go.
