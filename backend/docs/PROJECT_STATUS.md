# RAP Backend — Project Status

Living checklist. Updated at the end of every phase.

## Legend
✅ done · 🟡 in progress · ⬜ not started

---

## Phase 0 — Inspection & plan ✅
- Inspected empty `RAP_Backend`, the real frontend contracts (`lib/api`, `lib/auth`,
  `lib/rbac`), and the BRD. Recorded architectural conflicts + resolutions (see
  [ARCHITECTURE.md](ARCHITECTURE.md) "Frontend contract alignment").

## Phase 1 — Platform foundation ✅
- Root: `package.json`, strict `tsconfig` with `@rap/*` path aliases, `tsconfig.build`,
  `nest-cli.json`, `jest.config.js`, `.eslintrc.js`, `.prettierrc`, `.gitignore`,
  `.env.example`, `Dockerfile`, `README.md`.
- `packages/config` — validated, typed configuration (boots with dev defaults;
  enforces real secrets in production).
- `packages/logger` — structured, correlation-aware logging with PII/secret redaction.
- `packages/shared` — Role & Permission enums, domain state-machine enums, recruitment
  vocabulary, frontend enum mappers, `AppException` + error codes, pagination DTOs,
  generic `StateMachine`, `RequestContextStore` (AsyncLocalStorage), PII masking,
  US-states master data.
- `packages/auth` — JWT strategy, `JwtAuthGuard`/`PermissionsGuard`/`RolesGuard`,
  `@Public`/`@CurrentUser`/`@RequirePermissions`/`@RequireRoles`, `TokenService`
  (access + rotating refresh), `BcryptPasswordHasher`, RBAC role→permission map,
  MFA/SSO interfaces (contract-only).
- `apps/api` — bootstrap with global prefix `api/v1`, Helmet, cookie-parser, CORS
  (credentials), global validation pipe (field-level issues), global exception filter
  (FE-compatible body), pagination-header interceptor, correlation-id middleware,
  Swagger at `/api/v1/docs`, health/readiness probes.
- `apps/worker`, `apps/workflow-service` — placeholder application contexts (clearly labelled).
- **Verified live:** `npm install` clean · `tsc --noEmit` clean · API boots · `/health`,
  `/health/ready`, Swagger, Helmet, CORS expose-headers, `x-request-id`, and the 404
  error body all confirmed against the frontend's expected shapes.

## Phase 2 — Identity & RBAC ✅
- `services/admin` Users module (CRUD, roles, activate/deactivate) + audit framework
  (global AUDIT_RECORDER + `/admin/audit-logs`); `apps/api` Auth feature (login/refresh
  with rotation + reuse detection/logout/me/forgot/reset/mfa contract). Tests + e2e green.

## Phase 3 — Core recruitment entities ✅
- `services/candidate` (+ documents), `services/employer` (requirements + state machine),
  `services/recruiter` (profile/dashboard/performance, pipeline), `services/analytics`
  (recruiter DashboardSummary the FE consumes). Repository interfaces + in-memory
  adapters (empty apart from the bootstrap logins since 2026-10-14); list/search/filter; FE enum mappers. Verified live against FE contracts.

## Phase 4 — Workflow & compliance ✅
- Pipeline + compliance (pure rules engine) + submission workflow with state machines,
  RM/AM gates, compliance gate. Business-rule tests: gap>4wk→backup, interview conflict,
  NCA, rate confirmation, H1B verification, references (personal-email/<2), work-auth,
  tax-term eligibility, 1099 override, RM-only approval, AM exclusion, legal transitions.

## Phase 5 — Interviews, documents, notifications ✅
- `services/recruiter` interviews (schedule/confirm/reschedule/outcome + ±48h conflict);
  documents module (secure access + sensitive gating + audit); `packages/notifications`
  (provider-neutral, preferences, delivery log; wired to interview scheduling);
  `packages/integrations` interfaces; `apps/worker` placeholder consumers.

## Phase 6 — Analytics & external boundaries ✅
- `services/analytics` dashboards/funnel/source-performance; `packages/integrations`
  FastAPI `AiServiceClient` (timeout/retry/correlation), StorageProvider, Temporal client,
  email/SMS/calendar/e-sign/job-portal/enrichment provider interfaces + `/integrations/status`;
  `services/sourcing` (requests, AI boolean/match with deterministic fallback);
  `services/support` (tickets). Full OpenAPI at `/api/v1/docs`.

## Phase 7 — Prompt-gap closure ✅
Closed the remaining items from the full prompt audit (BRD portal features + rules 16–18):
- **Master-data / config API** (`services/admin/master-data`): `/admin/master-data` (+ visa-types,
  tax-terms, skills, job-categories, states, time-zones). Powers dropdowns for every portal.
- **Offers + placements** (`services/recruiter/placements`): `/offers` (extend/accept/decline/rescind)
  and `/placements` (+ follow-up log). Acceptance triggers **PSA + W-9** required docs (rule 17),
  creates a Placement, schedules **bi-weekly follow-ups** (rule 18), and advances the pipeline to PLACED.
- **Interview reminders** (rule 16): interview scheduling enqueues a durable T-10m + backup reminder;
  `apps/worker` runs a `ReminderConsumer` that polls and dispatches due reminders/follow-ups.
- **Employer portal** (`services/employer/profile`): `/employers/me/profile` (+ dashboard with real
  requirement metrics).
- **Temporal contracts** (`apps/workflow-service/contracts`): typed event payloads + activity
  interfaces + registry for all 12 §11 workflows.
- **Tests**: requirement lifecycle, sensitive-document access, offer/PSA-W9/placement, reminder
  delivery, and AI/HTTP client retry/timeout/not-configured.

## Phase 8 — All portals complete ✅
Closed the remaining BRD portal features so all 5 portals are complete at the API level:
- **Support KB / FAQ** (`services/support/kb`): `/support/kb` (search/get/create/publish; unpublished
  hidden from non-managers).
- **Billing & subscriptions** (`services/admin/billing`): `/admin/billing/invoices` (+ send/pay/void,
  invoice state machine) & `/admin/billing/subscriptions`; employer-scoped `/billing/me/invoices` +
  `/billing/me/subscription`. New `billing:view` / `billing:manage` permissions.
- **EEOC / OFCCP compliance reports** (`services/analytics`): `/analytics/compliance/eeoc` (aggregate,
  no individual data), `/analytics/compliance/ofccp` (audit-trail summary), `POST /analytics/exports`
  (async job contract). New `compliance:report:read` permission.
- **Candidate self-service portal** (`apps/api/modules/candidate-portal`): `/candidate/me/profile`,
  `/candidate/me/applications`, `/candidate/me/interviews`, `/candidate/me/documents`,
  `/candidate/jobs` (+ detail + apply), and candidate↔recruiter **messaging**
  (`/candidate/me/messages`, `/candidate/:id/messages`). App-level to avoid a services-layer cycle.

**All 5 BRD portals now complete at the API level.**

## Verified (all phases)
`tsc --noEmit` clean · `jest` **83/83** green (unit + e2e) · API + worker boot · full recruiter flow,
compliance engine, submission RM→AM chain, master-data, offer→placement (PSA/W-9 + follow-ups),
employer dashboard, KB, billing, EEOC/OFCCP reports, and the candidate self-service portal
(profile/jobs/apply/applications/messaging) all exercised live against the frontend contracts.

---

## Placeholders awaiting teammates
| Area | Owner | Interface defined here |
|------|-------|------------------------|
| Persistence (Postgres/Prisma) | Database repo | repository interfaces + `PERSISTENCE_DRIVER=prisma` adapter slots (Phase 3+) |
| AI parsing/matching/enrichment | AI-agents repo | `AiServiceClient` interface (Phase 6) |
| Temporal workflows | (shared) | workflow/activity contracts (Phase 6) |
| Redis cache/queues | Database repo | adapter behind `USE_REDIS` (Phase 5) |
| Object storage | Infra | `StorageProvider` interface (Phase 5) |
| Email/SMS/calendar/e-sign/job portals | Infra | provider interfaces (Phase 5–6) |
