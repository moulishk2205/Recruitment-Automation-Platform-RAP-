# RAP — Backend Gap Analysis & Completion Specification

**Audience:** RAP Backend Engineering Team
**Status:** Implementation-ready. Every item below is derived from the source at
`~/Downloads/RAP_Backend`, verified against a running instance on 2026-07-29.
**Scope:** Backend only. No frontend work is specified here.

---

## 0. How to read this document

Every gap is written as a **ticket**: what to build, where, with which contract, and what "done"
means. Where the frontend already expects a shape, that shape is given verbatim — build to it and
integration is zero-effort.

Priority: **P0** blocks a portal entirely · **P1** blocks a major module · **P2** quality/scale.
Effort: engineer-days for one mid-level backend engineer, excluding review.

---

## 1. Executive summary

### What exists

A **well-architected, strongly-typed NestJS API facade**: 23 controllers, **140 routes**, 8 domain
service modules, 6 shared packages, RBAC with 9 roles × 51 permissions, JWT + refresh-cookie auth,
`class-validator` DTOs on every input, Swagger annotations throughout, and an audit-log trail. The
domain modelling is genuinely good — state machines (`RequirementStatus`, `SubmissionStatus`),
approval chains (recruiter → RM → AM → client), and a clean ports-and-adapters layout.

### What does not exist

**There is no database.** No Prisma, no ORM, no schema, no migrations, no connection layer. All
state lives in **13 in-memory repository adapters** and is lost on every process restart.

There is also no queue, no cache, no event bus, no scheduler, no WebSocket layer, and no AI
integration of any kind.

```
Runtime dependencies (19 total, complete list):
  @nestjs/{common,config,core,jwt,passport,platform-express,swagger,throttler}
  bcryptjs · class-transformer · class-validator · cookie-parser · helmet
  passport · passport-jwt · reflect-metadata · rxjs · uuid

Absent:  @prisma/client · typeorm · drizzle · pg · bullmq · ioredis · redis
         @nestjs/schedule · @nestjs/event-emitter · @nestjs/websockets · socket.io
         kafkajs · amqplib · openai · @anthropic-ai/sdk · any LLM SDK
```

### Maturity assessment

| Dimension               | Maturity | Note                                              |
| ----------------------- | -------- | ------------------------------------------------- |
| API surface & contracts | **85%**  | Broad, typed, documented, frontend-verified       |
| Domain modelling        | **80%**  | State machines and approval chains are sound      |
| AuthN / AuthZ           | **80%**  | JWT + refresh + RBAC solid; gaps in §7            |
| **Persistence**         | **0%**   | **No database of any kind**                       |
| Async / eventing        | **5%**   | Two skeleton apps, contracts only, no runtime     |
| Notifications           | **35%**  | Abstraction + in-app store; no real transport     |
| AI integration          | **0%**   | No code, no SDK, no job model                     |
| Analytics / reporting   | **20%**  | One aggregate endpoint, no export, no org metrics |
| Observability           | **40%**  | Structured logger + audit log; no metrics/tracing |

> **Overall: ~45% of a production enterprise backend.**
> The API layer is genuinely strong. Everything _underneath_ it is missing. A demo is convincing;
> a restart erases the company's data.

### The three things that matter most

1. **P0 — Persistence.** Nothing else can be trusted until data survives a restart. Every other
   item in this document is built on top of it. **Do this first.**
2. **P0 — Async infrastructure.** Queue + scheduler + event bus. Notifications, SLA timers,
   escalation, and every AI job are impossible without it.
3. **P1 — Analytics/reporting service.** Four of the seven remaining portals are analytics-led and
   currently have one shared endpoint between them.

---

## 2. Module-by-module audit

| Module                        | Path                                 | Controllers | Status       | Assessment                                                                         |
| ----------------------------- | ------------------------------------ | ----------- | ------------ | ---------------------------------------------------------------------------------- |
| Auth                          | `packages/auth`                      | —           | **Complete** | JWT, refresh rotation, guards, RBAC decorators, 26 files. Production-shaped.       |
| Shared                        | `packages/shared`                    | —           | **Complete** | Enums, pagination DTO, error codes. Clean.                                         |
| Logger                        | `packages/logger`                    | —           | **Complete** | Structured logging with redaction.                                                 |
| Config                        | `packages/config`                    | —           | **Complete** | Typed env config.                                                                  |
| Admin — Users                 | `services/admin/src/users`           | 1           | **Complete** | Full CRUD + activate/deactivate + role assignment.                                 |
| Admin — Audit                 | `services/admin/src/audit`           | 1           | **Partial**  | Read-only list. No filters, no pagination, no retention.                           |
| Admin — Master data           | `services/admin/src/master-data`     | 1           | **Partial**  | Read-only. No write endpoints.                                                     |
| Admin — Billing               | `services/admin/src/billing`         | 2           | **Partial**  | Invoice/subscription CRUD; no payment gateway, no revenue aggregation.             |
| Employer — Requirements       | `services/employer/src/requirements` | 1           | **Complete** | Full lifecycle: create/assign/accept/decline/open/hold/close/cancel/sourcing.      |
| Recruiter — Pipeline          | `services/recruiter/src/pipeline`    | 1           | **Complete** | Stage transitions, notes, screening, backup.                                       |
| Recruiter — Submissions       | `services/recruiter/src/submissions` | 1           | **Complete** | Full RM/AM approval chain + timeline. Best module in the codebase.                 |
| Recruiter — Interviews        | `services/recruiter/src/interviews`  | 1           | **Complete** | Request/schedule/confirm/reschedule/cancel/outcome.                                |
| Recruiter — Placements/Offers | `services/recruiter/src/placements`  | 2           | **Complete** | Offer create/accept/decline/rescind, placement follow-up.                          |
| Recruiter — Profile           | `services/recruiter/src/profile`     | 1           | **Partial**  | Self-profile only. No team/manager views.                                          |
| Candidate                     | `services/candidate`                 | 2           | **Partial**  | Candidate CRUD + documents + self-service messaging. No dashboard aggregate.       |
| Compliance                    | `services/compliance`                | 1           | **Partial**  | `POST /compliance/evaluate` only. No rule management, no history.                  |
| Sourcing                      | `services/sourcing`                  | 1           | **Stubbed**  | `boolean-search`, `match`, `requests` — no scraper, no AI, no job model.           |
| Analytics                     | `services/analytics`                 | 1           | **Partial**  | One recruiter dashboard aggregate + an export stub.                                |
| Support                       | `services/support`                   | 2           | **Partial**  | Ticket entity + KB. No SLA engine, no escalation runtime.                          |
| Notifications                 | `packages/notifications`             | 1           | **Partial**  | In-app store + `EMAIL_PROVIDER`/`SMS_PROVIDER` ports. **No real transport bound.** |
| Integrations                  | `packages/integrations`              | —           | **Stubbed**  | Provider tokens/interfaces; no LinkedIn/Dice/Monster/Gmail/Twilio implementations. |
| **Worker**                    | `apps/worker`                        | —           | **Skeleton** | 3 files. `reminder.consumer.ts` has no broker to consume from.                     |
| **Workflow service**          | `apps/workflow-service`              | —           | **Skeleton** | Contracts (`workflow-events.ts`, `activities.ts`) only. No Temporal, no engine.    |
| **Persistence**               | —                                    | —           | **MISSING**  | 13 in-memory adapters. No schema, no migrations, no ORM.                           |

---

## 3. Portal support matrix

| Portal                              | Backend readiness     | Blocking gaps                                                                                                 |
| ----------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------- |
| **Recruiter**                       | ✅ **Full**           | None. Shipped and integrated.                                                                                 |
| **Administrator**                   | ✅ **Full**           | None. Shipped and integrated. Audit filters would improve it.                                                 |
| **Operations** (`RESOURCE_MANAGER`) | 🟡 **Partial (~60%)** | Review queue, assignment and pipeline all work. **SLA, escalation, workload, allocation entirely absent.**    |
| **Recruiting Manager**              | 🟡 **Partial (~40%)** | Approval chain exists. **No team model, no per-recruiter metrics, no manager hierarchy.**                     |
| **Account Manager**                 | 🟡 **Partial (~45%)** | `submission:client_submit` + billing exist. **No client/account entity, no client comms, no client reports.** |
| **Support**                         | 🟡 **Partial (~35%)** | Tickets + KB entities exist. **No SLA rules, no escalation engine, no assignment routing.**                   |
| **Candidate**                       | 🟡 **Partial (~50%)** | Profile, documents, apply, messaging exist. **No dashboard aggregate, no offer/interview timeline for self.** |
| **Executive / Super Admin**         | 🔴 **Minimal (~15%)** | Audit log only. **No platform analytics, org metrics, revenue, AI usage, or security dashboards.**            |

---

## 4. Missing feature matrix

### P0 — Foundation (blocks everything)

| #      | Feature                                                                                       | Portals affected     | Depends on | Effort      |
| ------ | --------------------------------------------------------------------------------------------- | -------------------- | ---------- | ----------- |
| **F1** | **Persistence layer** — Prisma + PostgreSQL, schema for all 13 aggregates, migrations, seed   | **All**              | —          | **15–20 d** |
| **F2** | **Async infrastructure** — Redis + BullMQ queues, `@nestjs/schedule`, `@nestjs/event-emitter` | All async features   | F1         | **5–8 d**   |
| **F3** | **Domain event bus** — publish on every state transition                                      | Ops, RM, Support, AI | F2         | **3–5 d**   |

### P1 — Portal enablers

| #       | Feature                                                                    | Portals             | Depends on | Effort      |
| ------- | -------------------------------------------------------------------------- | ------------------- | ---------- | ----------- |
| **F4**  | **SLA engine** — policy entity, timer, breach detection                    | Operations, Support | F1–F3      | **8–10 d**  |
| **F5**  | **Escalation engine** — rules, escalation records, notification hooks      | Operations, Support | F4         | **5–7 d**   |
| **F6**  | **Team & hierarchy model** — teams, membership, manager→recruiter          | Recruiting Mgr, Ops | F1         | **5–7 d**   |
| **F7**  | **Workload & capacity** — per-recruiter load, capacity config, allocation  | Operations, RM      | F6         | **5–7 d**   |
| **F8**  | **Client/Account entity** — accounts, contacts, account→requirement link   | Account Mgr         | F1         | **5–7 d**   |
| **F9**  | **Analytics service** — org/team/recruiter/client metric endpoints         | Ops, RM, AM, Exec   | F1         | **10–12 d** |
| **F10** | **Notification transport** — bind real SMTP/Twilio providers, delivery log | All                 | F2         | **4–6 d**   |
| **F11** | **Candidate dashboard aggregate** — self-service summary + timelines       | Candidate           | F1         | **3–4 d**   |
| **F12** | **Support SLA + routing** — ticket assignment, SLA rules, KB CRUD          | Support             | F4         | **6–8 d**   |

### P1/P2 — AI infrastructure

| #       | Feature                                                                           | Portals     | Depends on | Effort    |
| ------- | --------------------------------------------------------------------------------- | ----------- | ---------- | --------- |
| **F13** | **AI job model** — `AiJob` entity, status, retries, cost, correlation             | All AI      | F1, F2     | **5–7 d** |
| **F14** | **CrewAI orchestration client** — HTTP client to the agents service, job dispatch | All AI      | F13        | **6–8 d** |
| **F15** | **Prompt versioning + AI audit history** — prompt registry, execution log         | Exec, Admin | F13        | **4–6 d** |
| **F16** | **AI execution metrics** — tokens, latency, cost, success rate                    | Executive   | F13        | **3–4 d** |

### P2 — Enterprise hardening

| #       | Feature                                                                 | Portals       | Effort  |
| ------- | ----------------------------------------------------------------------- | ------------- | ------- |
| **F17** | Export service (CSV/XLSX generation, async, download links)             | All           | 4–6 d   |
| **F18** | Revenue analytics (invoice aggregation, MRR, margin)                    | Exec, AM      | 4–6 d   |
| **F19** | Security dashboard (failed logins, lockouts, anomalies)                 | Exec, Admin   | 3–5 d   |
| **F20** | Integrations (LinkedIn, Dice, Monster, Gmail/Outlook, Twilio, DocuSign) | Recruiter, AM | 15–25 d |

---

## 5. API gap matrix — build these endpoints

Contracts below are **normative**. Return shapes the frontend already understands are marked ✔.

### 5.1 Cross-cutting: pagination, filtering, sorting

**Problem.** `PaginationQueryDto` (`page`, `pageSize`) is inherited by every list DTO, but **list
endpoints return a bare array** with totals in `X-Total-*` headers. No list endpoint supports
`search` or `sort`.

**Instruction — apply to every list endpoint:**

1. Add to `PaginationQueryDto`:
   ```ts
   @IsOptional() @IsString()  search?: string;
   @IsOptional() @IsString()  sortBy?: string;     // whitelist per endpoint
   @IsOptional() @IsEnum(SortDir) sortDir?: 'asc' | 'desc' = 'desc';
   ```
2. Implement `search` as case-insensitive partial match over a **documented field list per
   endpoint** (below). Reject unknown `sortBy` with 400.
3. Return the envelope:
   ```jsonc
   { "items": [/* … */], "total": 128, "page": 1, "pageSize": 20 }
   ```
   **This is a breaking change** — coordinate a cutover with the frontend team; they have the
   envelope schema (`paginatedSchema`) already written and unused.

| Endpoint                | `search` must cover                                    | `sortBy` whitelist                           |
| ----------------------- | ------------------------------------------------------ | -------------------------------------------- |
| `GET /requirements`     | title, reference, clientName, location, skills         | createdAt, targetCloseDate, priority, status |
| `GET /candidates`       | firstName, lastName, email, headline, location, skills | updatedAt, matchScore, experienceYears       |
| `GET /submissions`      | candidateName, requirementTitle, clientName, reference | submittedAt, status                          |
| `GET /interviews`       | candidateName, requirementTitle, clientName            | scheduledAt, round                           |
| `GET /users`            | firstName, lastName, email, jobTitle                   | createdAt, lastLoginAt                       |
| `GET /admin/audit-logs` | action, actorId, resourceType, resourceId, ip          | timestamp                                    |

### 5.2 Confirmed contract drift — fix in backend

| #      | Issue                                                 | Detail                                                                                                                                 | Fix                                                                                                                               |
| ------ | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| **D1** | `GET /admin/audit-logs` omits `success` on 13/20 rows | Only set where an outcome was evaluated (`AUTH_TOKEN_REFRESH` omits it)                                                                | **Always emit `success: boolean`.** Frontend currently defaults absent→`true`, which is a guess.                                  |
| **D2** | `GET /interviews?status=` is overloaded               | Query `status` is interview _state_ enum, but the UI needs a time scope                                                                | Add `@IsOptional() @IsEnum(['upcoming','today','past']) scope?: string` as a **separate** param. Keep `status` as the state enum. |
| **D3** | Two stage vocabularies                                | Analytics funnel uses `SCREENED`/`INTERVIEWED`; pipeline uses `SCREENING`/`INTERVIEW`                                                  | Either unify, or document as intentional in Swagger. Do **not** silently return one for the other.                                |
| **D4** | `domainStatus` undocumented                           | `SubmissionView`/`RequirementView` expose both `status` (simplified) and `domainStatus` (real state machine). Undocumented in Swagger. | Document both. `domainStatus` is the field Operations acts on.                                                                    |
| **D5** | `/health` outside `/api/v1`                           | Excluded from global prefix                                                                                                            | Fine — but **document it**; clients must probe the origin, not the prefix.                                                        |

### 5.3 Missing endpoints — Operations Portal (P1)

```
GET    /operations/sla-policies                    sla:view      → SlaPolicy[]
POST   /operations/sla-policies                    sla:manage    ← CreateSlaPolicyDto
PATCH  /operations/sla-policies/:id                sla:manage    ← UpdateSlaPolicyDto
GET    /operations/sla-breaches                    sla:view      → SlaBreach[]   (?status,severity,ownerId)
GET    /operations/workload                        analytics:read → RecruiterWorkload[]
GET    /operations/escalations                     escalation:view → Escalation[]
POST   /operations/escalations/:id/acknowledge     escalation:manage
POST   /operations/escalations/:id/resolve         escalation:manage ← {resolution: string}
```

**Required DTOs:**

```ts
// SlaPolicy
{
  id: string;
  name: string;
  entityType: "REQUIREMENT" | "SUBMISSION" | "INTERVIEW" | "TICKET";
  fromStatus: string;
  toStatus: string;
  targetHours: number;
  warnAtPercent: number; // e.g. 80 → warn at 80% elapsed
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  active: boolean;
  createdAt: string;
}

// SlaBreach
{
  id: string;
  policyId: string;
  policyName: string;
  entityType: string;
  entityId: string;
  entityLabel: string; // human-readable
  ownerId: string | null;
  ownerName: string | null;
  dueAt: string;
  breachedAt: string | null;
  status: "ON_TRACK" | "AT_RISK" | "BREACHED" | "RESOLVED";
  elapsedHours: number;
  targetHours: number;
}

// RecruiterWorkload  ← the frontend cannot derive this correctly today
{
  recruiterId: string;
  recruiterName: string;
  activeRequirements: number;
  activeCandidates: number;
  pendingSubmissions: number;
  upcomingInterviews: number;
  capacity: number | null; // configured max
  utilizationPercent: number | null;
  slaAtRisk: number;
  slaBreached: number;
}

// Escalation
{
  id: string;
  reason: string;
  entityType: string;
  entityId: string;
  raisedBy: string;
  raisedAt: string;
  assignedTo: string | null;
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  status: "OPEN" | "ACKNOWLEDGED" | "RESOLVED";
  resolvedAt: string | null;
  resolution: string | null;
}
```

**Permissions to add** to `packages/shared/src/enums/permissions.enum.ts` and grant to
`RESOURCE_MANAGER` (and `ADMIN`, `SUPER_ADMIN`):
`sla:view`, `sla:manage`, `escalation:view`, `escalation:manage`.

### 5.4 Missing endpoints — Recruiting Manager (P1)

```
GET    /teams                                team:view    → Team[]
POST   /teams                                team:manage  ← CreateTeamDto {name, managerId}
GET    /teams/:id                            team:view    → Team
POST   /teams/:id/members                    team:manage  ← {userId}
DELETE /teams/:id/members/:userId            team:manage
GET    /teams/:id/metrics                    analytics:read → TeamMetrics
GET    /analytics/recruiters/:id/performance analytics:read → RecruiterPerformance
GET    /approvals/pending                    submission:review → PendingApproval[]
```

```ts
// Team
{
  id: string;
  name: string;
  managerId: string;
  managerName: string;
  memberCount: number;
  createdAt: string;
}

// TeamMetrics
{
  teamId: string;
  periodFrom: string;
  periodTo: string;
  submissions: number;
  interviews: number;
  placements: number;
  fillRate: number;
  avgTimeToFillDays: number | null;
  members: Array<{
    recruiterId: string;
    recruiterName: string;
    submissions: number;
    placements: number;
  }>;
}

// RecruiterPerformance
{
  recruiterId: string;
  recruiterName: string;
  periodFrom: string;
  periodTo: string;
  requirementsAssigned: number;
  submissions: number;
  submissionsApproved: number;
  submissionsRejected: number;
  interviews: number;
  offers: number;
  placements: number;
  approvalRate: number;
  avgTimeToSubmitHours: number | null;
}
```

New permissions: `team:view`, `team:manage`. Grant `team:view` to `RESOURCE_MANAGER`,
`team:manage` to `ADMIN`/`SUPER_ADMIN`. **Add a `RECRUITING_MANAGER` role** — it does not exist in
`Role` today; RM duties currently sit on `RESOURCE_MANAGER`.

### 5.5 Missing endpoints — Account Manager (P1)

```
GET    /accounts                       account:view   → Account[]   (?search,status,ownerId)
POST   /accounts                       account:manage ← CreateAccountDto
GET    /accounts/:id                   account:view   → Account
PATCH  /accounts/:id                   account:manage ← UpdateAccountDto
GET    /accounts/:id/requirements      requirement:view → Requirement[]
GET    /accounts/:id/submissions       submission:view  → Submission[]
GET    /accounts/:id/metrics           analytics:read   → AccountMetrics
GET    /accounts/:id/contacts          account:view     → Contact[]
POST   /accounts/:id/contacts          account:manage   ← CreateContactDto
```

```ts
// Account  — currently `clientName` is a free-text string on Requirement. Normalise it.
{
  id: string;
  name: string;
  industry: string | null;
  status: "PROSPECT" | "ACTIVE" | "DORMANT" | "CHURNED";
  ownerId: string | null;
  ownerName: string | null; // account manager
  contractStartDate: string | null;
  contractEndDate: string | null;
  slaPolicyId: string | null;
  createdAt: string;
}

// AccountMetrics
{
  accountId: string;
  openRequirements: number;
  totalSubmissions: number;
  placements: number;
  fillRate: number;
  avgTimeToFillDays: number | null;
  revenueToDate: number | null;
  currency: string;
}
```

New permissions: `account:view`, `account:manage`.
**Migration note:** add `accountId` FK to `Requirement`, backfill from `clientName`, keep
`clientName` as a denormalised display field so the existing frontend keeps working.

### 5.6 Missing endpoints — Support (P1)

```
GET    /support/tickets                   ticket:view   → Ticket[]  (?status,priority,assigneeId,search)
POST   /support/tickets                   ticket:manage ← CreateTicketDto
PATCH  /support/tickets/:id               ticket:manage ← UpdateTicketDto
POST   /support/tickets/:id/assign        ticket:manage ← {assigneeId}
POST   /support/tickets/:id/comments      ticket:manage ← {body, internal: boolean}
POST   /support/tickets/:id/resolve       ticket:manage ← {resolution}
POST   /support/tickets/:id/reopen        ticket:manage
GET    /support/kb/articles               ticket:view   → KbArticle[]  (?search,category)
POST   /support/kb/articles               ticket:manage ← CreateKbArticleDto
PATCH  /support/kb/articles/:id           ticket:manage
GET    /support/metrics                   analytics:read → SupportMetrics
```

Verify against the existing `services/support/src/domain/ticket.entity.ts` before writing new
entities — reuse it.

### 5.7 Missing endpoints — Candidate (P1)

```
GET    /candidate/me/dashboard      (self) → CandidateDashboard
GET    /candidate/me/applications   (self) → Application[]
GET    /candidate/me/interviews     (self) → Interview[]
GET    /candidate/me/offers         (self) → Offer[]
GET    /candidate/me/documents      (self) → Document[]
GET    /candidate/me/timeline       (self) → TimelineEntry[]
```

```ts
// CandidateDashboard
{ applications: number; activeApplications: number;
  interviewsScheduled: number; offersPending: number;
  profileCompletionPercent: number;
  nextInterview: { id, requirementTitle, scheduledAt, mode }|null; }
```

**Security requirement:** every `/candidate/me/*` route must scope by the JWT subject. A candidate
must never be able to read another candidate's records — enforce in the service layer, not the
controller.

### 5.8 Missing endpoints — Executive (P1)

```
GET /analytics/platform/overview     analytics:read → PlatformOverview
GET /analytics/platform/funnel       analytics:read → FunnelStage[]   (?from,to,accountId,teamId)
GET /analytics/organizations/:id     analytics:read → OrgMetrics
GET /analytics/revenue               billing:view   → RevenueMetrics  (?from,to,granularity)
GET /analytics/ai-usage              analytics:read → AiUsageMetrics
GET /analytics/security              audit:view     → SecurityMetrics
```

```ts
// PlatformOverview
{
  periodFrom: string;
  periodTo: string;
  totalUsers: number;
  activeUsers30d: number;
  totalRequirements: number;
  openRequirements: number;
  totalCandidates: number;
  submissions: number;
  placements: number;
  fillRate: number;
  avgTimeToFillDays: number | null;
}

// RevenueMetrics
{
  periodFrom: string;
  periodTo: string;
  currency: string;
  invoiced: number;
  collected: number;
  outstanding: number;
  mrr: number | null;
  series: Array<{ period: string; invoiced: number; collected: number }>;
}

// AiUsageMetrics
{
  periodFrom: string;
  periodTo: string;
  totalJobs: number;
  succeeded: number;
  failed: number;
  retried: number;
  avgLatencyMs: number;
  totalTokens: number;
  estimatedCost: number;
  currency: string;
  byAgent: Array<{ agent: string; jobs: number; successRate: number; avgLatencyMs: number }>;
}

// SecurityMetrics
{
  periodFrom: string;
  periodTo: string;
  failedLogins: number;
  lockouts: number;
  mfaAdoptionPercent: number;
  privilegedAccounts: number;
  permissionChanges: number;
  topFailedActors: Array<{ actorId: string; attempts: number; lastAt: string }>;
}
```

### 5.9 Missing endpoints — AI infrastructure (P1)

```
POST /ai/jobs                    ai:run    ← CreateAiJobDto {agent, input, entityType, entityId}
GET  /ai/jobs                    ai:view   → AiJob[]  (?status,agent,entityId)
GET  /ai/jobs/:id                ai:view   → AiJob
POST /ai/jobs/:id/retry          ai:run
GET  /ai/prompts                 ai:view   → PromptTemplate[]
POST /ai/prompts                 ai:manage ← CreatePromptDto
GET  /ai/prompts/:id/versions    ai:view   → PromptVersion[]
```

```ts
// AiJob
{
  id: string;
  agent: "REQUIREMENT" |
    "SOURCING" |
    "RESUME" |
    "MATCHING" |
    "COMPLIANCE" |
    "COMMUNICATION" |
    "ANALYTICS";
  status: "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED" | "CANCELLED";
  entityType: string | null;
  entityId: string | null;
  promptVersionId: string | null;
  attempts: number;
  maxAttempts: number;
  inputHash: string;
  output: unknown | null;
  error: string | null;
  tokensIn: number | null;
  tokensOut: number | null;
  costEstimate: number | null;
  queuedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  latencyMs: number | null;
  correlationId: string;
}
```

New permissions: `ai:view`, `ai:run`, `ai:manage`.

**Architectural instruction:** the backend must **not** call an LLM directly. It dispatches a job to
the `agents/` CrewAI service and tracks it. Keep the provider abstraction in `packages/integrations`.
Every AI feature must degrade gracefully when the agents service is down — return the job in
`QUEUED`/`FAILED`, never block a user-facing request.

### 5.10 Missing endpoints — Export (P2)

```
POST /exports                 report:export ← {type, format:'CSV'|'XLSX', filters}
GET  /exports/:id             report:export → ExportJob {id,status,downloadUrl,expiresAt}
```

Replaces the current `POST /analytics/exports` stub. Must be async (queue-backed).

---

## 6. Database gap — **the critical section**

### 6.1 Current state

**There is no database.** Verified:

- No `schema.prisma` anywhere in the repository.
- No `prisma/` directory.
- No ORM, driver, or connection library in `package.json`.
- **13 in-memory repository adapters** hold all state:
  `in-memory-{user,candidate,requirement,submission,pipeline,interview,placements,notification,audit,vendor,recruiter-profile}.repository.ts` and peers.

**Consequences:** all data is lost on restart; no concurrency safety; no transactions; no
referential integrity; no query performance characteristics; horizontal scaling is impossible
(each instance would hold different data).

### 6.2 Instruction: implement persistence (F1)

The ports-and-adapters layout means **no domain or controller code needs to change**. Each
`in-memory-*.repository.ts` implements an interface; write a Prisma adapter against the same
interface and swap the provider binding in the module.

**Steps:**

1. Add `prisma` + `@prisma/client`; create `prisma/schema.prisma`.
2. Model the entities in §6.3.
3. Generate the initial migration.
4. For each of the 13 adapters, add `prisma-<name>.repository.ts` implementing the identical port.
5. Swap DI bindings module by module. Keep the in-memory adapters — bind them in tests.
6. Port the existing seed users/requirements/candidates into `prisma/seed.ts` so demos still work.

**Do not** change the repository interfaces. That is what makes this a low-risk change.

### 6.3 Required schema

Entities implied by existing code (**must exist**):

`User` · `Requirement` · `Candidate` · `PipelineEntry` · `Submission` · `Interview` · `Offer` ·
`Placement` · `Document` · `Notification` · `NotificationPreference` · `AuditLog` · `Invoice` ·
`Subscription` · `Vendor` · `RecruiterProfile` · `EmployerProfile` · `Ticket` · `KbArticle` ·
`MasterDataItem`

New entities required by §5 (**add**):

`Account` · `AccountContact` · `Team` · `TeamMember` · `SlaPolicy` · `SlaBreach` · `Escalation` ·
`AiJob` · `PromptTemplate` · `PromptVersion` · `ExportJob` · `RecruiterCapacity`

### 6.4 Relationships and constraints

| Relationship                                    | Requirement                                           |
| ----------------------------------------------- | ----------------------------------------------------- |
| `Requirement.accountId → Account.id`            | FK, `ON DELETE RESTRICT`. Backfill from `clientName`. |
| `Requirement.assignedRecruiterId → User.id`     | FK nullable                                           |
| `Submission.candidateId → Candidate.id`         | FK, cascade on candidate delete = RESTRICT            |
| `Submission.requirementId → Requirement.id`     | FK RESTRICT                                           |
| `Submission.pipelineEntryId → PipelineEntry.id` | FK nullable                                           |
| `PipelineEntry (candidateId, requirementId)`    | **UNIQUE** — prevents duplicate pipeline entries      |
| `Interview.submissionId → Submission.id`        | FK                                                    |
| `Offer.submissionId → Submission.id`            | FK                                                    |
| `TeamMember (teamId, userId)`                   | **UNIQUE** composite                                  |
| `SlaBreach.policyId → SlaPolicy.id`             | FK                                                    |
| `AiJob.promptVersionId → PromptVersion.id`      | FK nullable                                           |

**Audit fields on every table:** `createdAt`, `updatedAt`, `createdBy`, `updatedBy`, and
`deletedAt` (soft delete) on `User`, `Candidate`, `Requirement`, `Account`.

### 6.5 Required indexes

```
User            (email UNIQUE) (status) (lastLoginAt)
Requirement     (accountId) (assignedRecruiterId) (domainStatus) (priority) (createdAt)
                (reference UNIQUE)
Candidate       (email UNIQUE) (status) (updatedAt) GIN(skills)
PipelineEntry   (requirementId, stage) (candidateId)
Submission      (requirementId) (candidateId) (domainStatus) (submittedAt)
                (reference UNIQUE)
Interview       (scheduledAt) (candidateId) (status)
AuditLog        (timestamp DESC) (actorId) (action) (correlationId)
SlaBreach       (status, dueAt) (ownerId)
AiJob           (status, queuedAt) (agent) (entityType, entityId) (correlationId)
Notification    (userId, readAt)
```

`AuditLog` and `AiJob` will be the highest-volume tables — **partition by month** if a >12-month
retention is expected.

---

## 7. Security audit

### Already correct — do not regress

JWT + httpOnly refresh cookie · refresh rotation · `helmet` · `@nestjs/throttler` · global
`ValidationPipe` with `whitelist: true` · `class-validator` on every DTO · RBAC guards with
`@RequirePermissions` on **every** privileged route · audit logging · `bcryptjs` password hashing ·
log redaction in `packages/logger`.

### Gaps to close

| #       | Gap                                 | Severity                | Instruction                                                                                                                                                                                                                                            |
| ------- | ----------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **S1**  | `bcryptjs` (pure JS)                | Medium                  | Migrate to `argon2id` (or native `bcrypt`). `bcryptjs` is materially slower, which forces a lower work factor.                                                                                                                                         |
| **S2**  | Throttler applied globally only     | High                    | Add strict per-route limits on `POST /auth/login`, `/auth/refresh`, `/auth/forgot-password` (e.g. 5/min/IP + 10/hour/account). Credential stuffing is otherwise viable.                                                                                |
| **S3**  | No account lockout                  | High                    | Lock after N consecutive failures with exponential backoff; emit an audit event; surface in the Security dashboard (§5.8).                                                                                                                             |
| **S4**  | MFA modelled but not enforced       | High                    | `mfaEnabled` exists on the user and `LoginResponse` carries `mfaRequired`/`mfaChallengeId`, but there is **no challenge verification flow**. Implement `POST /auth/mfa/verify` end-to-end (a stub route exists) and enforce for `ADMIN`/`SUPER_ADMIN`. |
| **S5**  | No field-level encryption           | High                    | Encrypt at rest: candidate PII (phone, DOB), document contents, `workAuthorization`, and any SSN/passport data. `candidate:read_sensitive` gates _reads_ but the data is stored in clear.                                                              |
| **S6**  | No tenant isolation                 | Critical (multi-tenant) | `organizationId` exists on `User` but is **not enforced in queries**. Any authenticated user can read any org's data. Add a mandatory org scope in the repository layer before onboarding a second customer.                                           |
| **S7**  | Audit log is mutable and unfiltered | Medium                  | Append-only enforcement (DB permissions or hash chain), plus retention policy and filter/pagination (§5.1).                                                                                                                                            |
| **S8**  | No CSRF defence                     | Medium                  | Refresh cookie is `SameSite=Lax`, which covers most cases. If cross-site embedding is ever needed, add a double-submit token.                                                                                                                          |
| **S9**  | No secret rotation                  | Medium                  | JWT signing key is static config. Add key-ID-based rotation.                                                                                                                                                                                           |
| **S10** | Password policy client-side only    | Low                     | Frontend enforces ≥12 chars + complexity. **Enforce server-side** in `CreateUserDto`/reset — currently only `@MinLength(12)`.                                                                                                                          |

---

## 8. Performance audit

Current characteristics are **not measurable** — in-memory arrays with linear scans behave nothing
like a database. Everything here applies post-F1.

| #      | Issue                                     | Instruction                                                                                                                            |
| ------ | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| **P1** | List endpoints load everything            | Enforce a **maximum `pageSize` of 100** (already in the DTO) and make pagination mandatory at the repository layer.                    |
| **P2** | N+1 risk on view assembly                 | `SubmissionView` joins candidate + requirement + client. Use Prisma `include`, not per-row lookups.                                    |
| **P3** | No caching                                | Add Redis caching for `/admin/master-data` (near-static), RBAC permission resolution, and analytics aggregates (5–15 min TTL).         |
| **P4** | Analytics computed on demand              | Pre-aggregate into a `MetricsDaily` rollup table via a nightly scheduled job. Do not compute org-wide funnels per request.             |
| **P5** | No async job execution                    | Long operations (AI, exports, bulk import) must return `202 Accepted` + job id and run on BullMQ. Never hold an HTTP connection.       |
| **P6** | `apps/worker` has no broker               | Wire to Redis/BullMQ; `reminder.consumer.ts` currently consumes nothing.                                                               |
| **P7** | `apps/workflow-service` is contracts-only | Either implement (Temporal, per the original architecture) or **delete it** — a skeleton app implies a capability that does not exist. |
| **P8** | No observability                          | Add `/metrics` (Prometheus), OpenTelemetry tracing with the existing `correlationId`, and slow-query logging.                          |

---

## 9. Backend roadmap

Sequenced by dependency. **Phase A is mandatory before anything else.**

### Phase A — Foundation (P0) · ~25–33 d

- **F1** Persistence: Prisma + PostgreSQL, schema §6.3, migrations, 13 adapters, seed
- **F2** Async: Redis, BullMQ, `@nestjs/schedule`, `@nestjs/event-emitter`
- **F3** Domain event bus on every state transition
- **S2, S3, S10** auth hardening (cheap, do them here)
- **D1** always emit `success` on audit logs
- §5.1 pagination envelope + `search`/`sort` (coordinate cutover with frontend)

**Exit criteria:** data survives restart; a queued job executes; a scheduled job fires; every list
endpoint returns `{items,total,page,pageSize}` and supports `search`.

### Phase B — Operations (P1) · ~18–24 d

- **F4** SLA engine · **F5** Escalation engine · **F7** Workload & capacity
- Endpoints §5.3 · permissions `sla:*`, `escalation:*`
- **D2** interviews `scope` parameter

**Exit criteria:** Operations Portal is fully buildable.

### Phase C — Recruiting Manager (P1) · ~15–19 d

- **F6** Team & hierarchy · **F9** (partial) team/recruiter metrics
- Endpoints §5.4 · add `RECRUITING_MANAGER` role · permissions `team:*`

### Phase D — Account Manager (P1) · ~15–19 d

- **F8** Account entity + `Requirement.accountId` migration + backfill
- Endpoints §5.5 · permissions `account:*`

### Phase E — Support (P1) · ~10–14 d

- **F12** ticket lifecycle, routing, SLA rules reusing F4, KB CRUD
- Endpoints §5.6

### Phase F — Candidate + Notifications (P1) · ~10–14 d

- **F11** candidate dashboard/timelines (§5.7) with strict self-scoping (§5.7 security note)
- **F10** real notification transport + delivery log

### Phase G — AI infrastructure (P1/P2) · ~18–25 d

- **F13** AiJob model · **F14** CrewAI dispatch client · **F15** prompt versioning · **F16** metrics
- Endpoints §5.9 · permissions `ai:*`

### Phase H — Executive + hardening (P2) · ~20–30 d

- **F9** (remainder) platform/org analytics · **F18** revenue · **F19** security dashboard
- **F17** export service · **P3, P4, P8** caching, rollups, observability
- **S4** MFA enforcement · **S5** field encryption · **S6** tenant isolation

**Total: ~130–180 engineer-days** (≈6–9 months for one engineer; ≈3–4 months for a team of three
with parallelisation after Phase A).

---

## 10. Explicitly **do not** build

| Item                                       | Reason                                                                                                 |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| A second auth system                       | Current JWT + refresh + RBAC is sound. Extend it.                                                      |
| Changes to repository **interfaces**       | The ports are what make F1 low-risk. Add adapters only.                                                |
| Direct LLM calls from this backend         | AI belongs in the `agents/` service. This backend dispatches and tracks jobs.                          |
| A bespoke queue                            | Use BullMQ.                                                                                            |
| Rewriting `services/recruiter/submissions` | It is the strongest module in the codebase. Use it as the reference for new domains.                   |
| GraphQL                                    | The frontend is built on typed REST with Zod contracts. Switching would invalidate all of it.          |
| Renaming existing fields                   | `status` vs `domainStatus` is confusing but **the frontend depends on both**. Document; do not rename. |

---

## 11. Definition of done — applies to every ticket

1. Prisma entity + migration + updated seed.
2. Repository port + Prisma adapter (in-memory adapter kept for tests).
3. Service with business rules and state-transition validation.
4. Controller with `@RequirePermissions`, `@ApiOperation`, `@ApiResponse`.
5. Request DTO with `class-validator`; response interface exported.
6. Permission added to the enum **and** granted in `role-permissions.ts`.
7. Audit-log event emitted for every state change.
8. Domain event published (post-F3).
9. Unit tests for the service; e2e test for the route including a **403 case**.
10. Swagger updated; pagination envelope used for lists.
11. Backward compatibility confirmed against the frontend contracts in
    `RAP_frontend/lib/api/contracts/`.
