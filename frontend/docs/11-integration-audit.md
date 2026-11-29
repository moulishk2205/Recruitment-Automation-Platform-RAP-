# 11 · Integration Audit — 2026-07-28

First live integration of `RAP_frontend` against `RAP_Backend`. Findings are based on
running both services, executing real HTTP calls, and validating live responses against the
frontend Zod contracts — not inspection alone.

**Environment**

|                |                                                                                        |
| -------------- | -------------------------------------------------------------------------------------- |
| Backend        | `~/Downloads/RAP_Backend`, NestJS on `:4000`, prefix `/api/v1`, in-memory repositories |
| Frontend       | `~/Downloads/RAP_frontend`, Next.js on `:3000`                                         |
| Credentials    | `recruiter@spairotech.com` / `Passw0rd!23`                                             |
| Refresh cookie | `rap_rt`                                                                               |

---

## Headline

**The backend was not the problem.** Every endpoint the Recruiter Portal uses was implemented,
authenticated, permission-guarded, and returning correctly-shaped data. All seven live responses
passed the frontend's own Zod schemas with zero mismatches.

Every user-visible failure was a **frontend** defect — specifically in how query parameters were
constructed. None of it was related to AI/CrewAI, which is genuinely not integrated yet and is not
the cause of any error observed.

**Functional state:** ~35% before the audit → **~90%** after the fixes below.

---

## Verification performed

```
Contract validation (live responses vs. frontend Zod schemas)
  PASS  requirements   PASS  candidates   PASS  pipeline    PASS  submissions
  PASS  interviews     PASS  dashboard    PASS  auth/me
```

Live enum values were also compared field-by-field against the frontend schemas —
`status`, `employmentType`, `priority`, `workAuthorization`, `source`, `stage`, `mode`,
funnel stages, activity types, metric formats. All within contract.

---

## Issues found and fixed

### 1 · Empty query parameters rejected — CRITICAL — Frontend

Broke: Requirements, Candidates, Submissions, Interviews (the "Something went wrong · Validation
failed" screens).

**Root cause.** `buildUrl()` dropped `undefined` and `null` but not `""`. Filter state initialises
to `""`, so every list request sent `?search=&status=`. To NestJS an empty parameter is a _present_
value: `@IsEnum` evaluated it and returned `400 VALIDATION_FAILED`.

```
GET /requirements?search=&status=   →  400  "status must be one of the following values: …"
GET /requirements                   →  200  6 records
```

**File.** `lib/api/client.ts`
**Fix.** Skip empty/whitespace-only string values when building the query string.

---

### 2 · Reporting preset sent as a date — CRITICAL — Frontend

Broke: Reports (all panels).

**Root cause.** `ReportsView` passed the preset literal (`"30d"`) as `from`; the endpoint validates
it with `@IsISO8601()` → 400.

**Files.** `apps/recruiter/components/reports-view.tsx`, `lib/utils/client-filters.ts`
**Fix.** `rangeToIsoFrom()` resolves presets to an ISO instant, truncated to start-of-day.

---

### 3 · Requirement status enum drift — HIGH — Frontend

**Root cause.** The frontend enum contained `INTERVIEWING` and `FILLED`, which do not exist in the
backend `RequirementStatus`; it lacked `ASSIGNED`, `ACCEPTED`, `SHORTLISTED`, `CANCELLED`, which do.
Selecting "Interviewing" or "Filled" returned 400, and a requirement moved to `ASSIGNED` via
`POST /requirements/:id/assign` would have failed Zod parsing.

**Files.** `lib/api/contracts/recruitment.ts`, `apps/recruiter/components/requirements-view.tsx`
**Fix.** Enum and dropdown aligned to the backend exactly.

---

### 4 · Filters rendered but never sent — HIGH — Frontend

**Root cause.** Requirements' Priority/Type and Candidates' Source/Work-auth selects were local
state only; the service forwarded just `status`. The controls appeared functional and did nothing.

**Files.** `lib/api/services/recruitment.services.ts`, requirements/candidates views
**Fix.** `priority` (requirements) and `source` + `workAuthorization` (candidates) now go to the
API. `employmentType` has no backend filter, so it narrows loaded rows client-side.

---

### 5 · Interview scope sent as interview status — HIGH — Frontend

**Root cause.** The Upcoming/Today/Past tabs sent `?status=upcoming`, but the backend `status` is
the interview _state_ enum → 400 on every tab.

**Files.** `apps/recruiter/components/interviews-view.tsx`, `lib/utils/client-filters.ts`
**Fix.** Scope is a time window the API does not model, so it is applied client-side against
`scheduledAt`.

---

### 6 · Infinite refetch loop — CRITICAL — Frontend (introduced and fixed during this audit)

**Root cause.** The first version of fix #2 called `new Date()` during render. The resulting
millisecond-precision timestamp became part of the TanStack Query key, so every render produced a
new key → refetch → render. The backend rate-limiter caught it: a burst of `429 Too Many Requests`.

**Files.** `apps/recruiter/components/reports-view.tsx`, `lib/utils/client-filters.ts`
**Fix.** `useMemo` on `range`, plus start-of-day truncation so the key is stable even without it.

> Worth internalising: any value derived from "now" that reaches a query key must be quantised.
> The failure mode is a silent request storm, not an error.

---

## Not a bug — backend gaps to schedule

### `search` is not implemented anywhere — MEDIUM — Backend

No list DTO declares a `search` field, and NestJS runs `whitelist: true`, so the parameter was
silently discarded. Search boxes would have appeared broken rather than errored.

**Interim.** Client-side filtering over loaded rows (`lib/utils/client-filters.ts`) so the boxes
work today. **This only searches the current page** and must move server-side.

**Ask.** Add `search?: string` to `ListRequirementsQueryDto`, `ListCandidatesQueryDto`,
`ListSubmissionsQueryDto`, `ListInterviewsQueryDto`, matching across the obvious human fields.

### Pagination — MEDIUM — Both

The backend returns a bare array plus `X-Total-*` headers; the frontend renders pagination controls
but keeps them disabled. Wiring the headers through is a small, coordinated change.

### Two stage vocabularies — LOW — Both

Analytics funnel uses `SCREENED`/`INTERVIEWED`; the pipeline board uses `SCREENING`/`INTERVIEW`.
Both are intentional today (a funnel counts transitions, a board shows current state). Confirm
whether they should be unified.

---

## Feature state

| Area                                   | State              | Note                                                                            |
| -------------------------------------- | ------------------ | ------------------------------------------------------------------------------- |
| Login / logout / refresh / RBAC        | **Working**        | Real JWT, `rap_rt` cookie, 22 permissions drive nav                             |
| Dashboard KPIs                         | **Working**        | Live metrics                                                                    |
| Requirements list + filters            | **Working**        | status + priority server-side; type + search client-side                        |
| Candidates list + filters              | **Working**        | status + source + work-auth server-side; search client-side                     |
| Pipeline board                         | **Working**        | 6 stages, live cards, match scores                                              |
| Submissions                            | **Working**        | status filter server-side                                                       |
| Interviews                             | **Working**        | scope/mode/search client-side                                                   |
| Reports KPIs                           | **Working**        | live metrics                                                                    |
| **Charts**                             | **Not built**      | Data arrives (`funnel`, `pipeline`); Recharts installed but no chart components |
| **Detail pages**                       | **Not built**      | `requirements/[id]`, `candidates/[id]`, `requirements/new`                      |
| **Write actions**                      | **Not wired**      | Backend has POST/PATCH/assign/accept/transition; buttons are inert              |
| **AI sourcing / match explainability** | **Not integrated** | Expected — CrewAI not connected                                                 |

### On the "static buttons"

Export, New requirement, Add candidate, Run AI sourcing, Schedule interview, New submission are
**presentation-only** — they were never wired, by design, while the API was absent. This is not a
regression. The backend now exposes the mutation endpoints, so they can be implemented.

---

## Action plan

**Done in this audit** — issues 1–6 above; `typecheck`, `lint`, `format`, production build all pass;
every screen verified against the live API with zero console errors.

**Next, in order**

1. **Write actions** (High) — wire create/update/assign/accept/transition to the existing endpoints;
   add mutation + optimistic-invalidate patterns.
2. **Detail pages** (High) — `requirements/[id]`, `candidates/[id]`, `requirements/new`.
3. **Charts** (Medium) — Recharts components for funnel, candidates-by-stage, time-to-fill,
   source effectiveness, using the brand `--chart-1…6` tokens.
4. **Server-side search** (Medium, backend) — then delete the client-side fallback.
5. **Pagination** (Medium, both) — consume `X-Total-*`, enable the controls.
6. **Persistence** (Backend) — repositories are in-memory; data resets on restart.
7. **403/404/500 pages** (Low) — declared in `routes.ts`, not yet implemented.

---

## Configuration reference

```bash
# frontend .env.local — verified correct
NEXT_PUBLIC_API_BASE_URL=http://localhost:4000/api/v1
NEXT_PUBLIC_DEV_PREVIEW=false
```

Environment, CORS (credentialed, exact origin), and the cookie name were all correct and caused no
failures. `src/middleware.ts` already reads `rap_rt`, matching the backend.
