# RAP — Project Context Memory (V1)

**Purpose:** permanent engineering memory for the RAP frontend. Written so a new engineer — or a
future AI session with no conversation history — can continue development from a cold start.

**Maintain this document.** Update it at the end of every phase. It is the project's source of
truth for _why_ things are the way they are; the code is the source of truth for _what_ they are.

Last updated: 2026-07-30 · Covers everything through the Recruiter Portal **v2 requirement-centric
workflow**, the Operations Portal build, and the Enterprise-Minimalism design refresh.

> **Revision log** — append, never rewrite.
>
> | Date       | Change                                                                                                                                                       |
> | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
> | 2026-07-29 | V1 created. Through Administrator Portal + Operations backend audit.                                                                                         |
> | 2026-07-30 | Operations Portal built · design refresh (§10) · **Recruiter v2 requirement-centric workflow (§11)** · auth redirect-loop fix · **dialog scroll fix (§13)**. |

---

## 1. Project overview

### What RAP is

**Recruitment Automation Platform** — an AI-powered recruitment operating system. Not an ATS, not a
CRM, not a résumé parser. It automates the repetitive 70–80% of recruiter work (sourcing, parsing,
matching, compliance, communication, scheduling, reporting) while humans keep every final decision.

Tagline: _Automate. Accelerate. Acquire the Best._

### Core philosophy — this drives UI decisions

- Humans decide; AI executes.
- Every AI recommendation must be **explainable**.
- Every workflow must be **auditable**.
- No AI decision is irreversible.

### Four-repository architecture

| Repo        | Owns                                               | Stack                                 | This repo? |
| ----------- | -------------------------------------------------- | ------------------------------------- | ---------- |
| `frontend/` | All UI, portals, dashboards, client auth lifecycle | Next.js 15, React 19, TS, Tailwind v4 | **Yes**    |
| `backend/`  | Business logic, REST APIs, workflows               | NestJS (+ FastAPI planned)            | No         |
| `agents/`   | AI agents, matching, parsing, comms                | CrewAI, Claude, Gemini                | No         |
| `database/` | Schema, migrations, cache                          | PostgreSQL, Prisma, Redis             | No         |

> **Local paths:** frontend `~/Downloads/RAP_frontend`, backend `~/Downloads/RAP_Backend`.
> Frontend dev server :3000. Backend :4000 with global prefix `/api/v1`.

### Roles (9 — must match backend `packages/shared/src/enums/roles.enum.ts`)

`RECRUITER` · `RESOURCE_MANAGER` · `ACCOUNT_MANAGER` · `EMPLOYER` · `CANDIDATE` · `SUPPORT` ·
`AUDITOR` · `ADMIN` · `SUPER_ADMIN`

> There is **no `RECRUITING_MANAGER` role** in the backend. RM duties currently sit on
> `RESOURCE_MANAGER`. Adding it is a backend task (see `13-backend-gap-analysis.md` §5.4).

### Technology stack (locked)

Next.js 15.5 App Router · React 19.1 · TypeScript strict · Tailwind CSS v4 · TanStack Query v5 ·
TanStack Table v8 · React Hook Form + Zod · Radix UI primitives · lucide-react · next-themes ·
sonner · date-fns · Recharts (installed, not yet used)

### Bootstrap login accounts (all use `Passw0rd!23`)

There is **no demo or mock business data** anywhere in the platform — not in the frontend,
the backend's in-memory mode, or the RAP_DB seed. A fresh install is empty: requirements
come from recruiters, candidates only from real sourcing. The only preloaded records are
these sign-in accounts, one per internal role (backend in-memory mode and `RAP_DB`
`npm run db:seed`, same ids and password hash in both):

```
recruiter@spairotech.com   RECRUITER          Riya Recruiter
admin@spairotech.com       ADMIN              Aria Admin
super.admin@spairotech.com SUPER_ADMIN        Sana Super
rm@spairotech.com          RESOURCE_MANAGER   Ravi Manager
am@spairotech.com          ACCOUNT_MANAGER    Alex Account
support@spairotech.com     SUPPORT            Sam Support
auditor@spairotech.com     AUDITOR            Ada Auditor
```

No employer or candidate login is seeded; an admin creates those for real organizations
and people (`POST /users`). Change the bootstrap password on any shared deployment, and do
not surface these credentials in the UI.

---

## 2. Current development status

| Portal                 | Frontend        | Backend | Notes                                                                                                        |
| ---------------------- | --------------- | ------- | ------------------------------------------------------------------------------------------------------------ |
| **Recruiter**          | ✅ **Complete** | ✅ Full | 8 screens, live data, 5 write workflows. Reference implementation.                                           |
| **Administrator**      | ✅ **Complete** | ✅ Full | 6 screens: dashboard, users (full CRUD + roles + activate), audit logs, billing, master data, system health. |
| **Operations**         | 🔴 Not started  | 🟡 ~60% | Audit + IA complete (`12-operations-portal-audit.md`). SLA/escalation/workload absent from backend.          |
| **Recruiting Manager** | 🔴 Not started  | 🟡 ~40% | No team model, no per-recruiter metrics, no `RECRUITING_MANAGER` role.                                       |
| **Account Manager**    | 🔴 Not started  | 🟡 ~45% | No `Account` entity — `clientName` is free text on Requirement.                                              |
| **Support**            | 🔴 Not started  | 🟡 ~35% | Ticket + KB entities exist; no SLA/escalation/routing.                                                       |
| **Candidate**          | 🔴 Not started  | 🟡 ~50% | Profile/docs/apply exist; no dashboard aggregate, no self-timeline.                                          |
| **Executive**          | 🔴 Not started  | 🔴 ~15% | Audit log only. No platform/org/revenue/AI/security analytics.                                               |

### Recruiter Portal — what works today

Screens: Login · Dashboard · Requirements · Candidates · Pipeline · Submissions · Interviews ·
Reports · Settings.
Write workflows: **New requirement** · **Add candidate** · **Schedule interview** ·
**New submission** · **Pipeline stage advance**. Plus CSV export on 3 screens.

### Administrator Portal — what works today

Dashboard (user stats, role distribution, recent audit, privileged accounts with MFA status) ·
Users (list, filters, create, edit, assign roles, activate/deactivate, export) · Audit logs
(filter, search, export) · Billing (invoices with send/pay/void, subscriptions) · Master data ·
System health (live `/health` + `/health/ready` probes).

### Not built anywhere yet

Detail pages (`requirements/[id]`, `candidates/[id]`) · charts (Recharts installed, unused) ·
edit/delete/bulk actions · import · `403`/`404`/`500` pages · pagination (controls render disabled)
· AI features (all flagged off).

---

## 3. Frontend architecture

### Folder structure — **FIXED, do not restructure**

The user has twice mandated this. It matches an approved architecture diagram. No monorepo tooling,
no renamed or added application folders. `docs/` was the one approved addition.

```
RAP_frontend/
├── apps/                    Portal feature modules
│   ├── recruiter/{components,constants,hooks,types}
│   └── admin/{components,constants}
├── src/
│   ├── app/                 Next.js App Router ONLY (routes + metadata)
│   │   ├── (auth)/          Public group: login, forgot-password, reset-password
│   │   └── (portal)/        Protected group: RouteGuard + PortalShell
│   │       ├── recruiter/{dashboard,requirements,candidates,pipeline,
│   │       │              submissions,interviews,reports,settings}
│   │       └── admin/{dashboard,users,audit-logs,billing,master-data,settings}
│   └── middleware.ts        Edge auth redirect
├── components/
│   ├── ui/                  Primitives (button, card, badge, input, label, table,
│   │                        avatar, tabs, select, skeleton, dialog, textarea)
│   ├── layout/              sidebar, topbar, portal-shell, dev-preview-banner
│   ├── shared/              providers, page-header, data-table, data-toolbar,
│   │                        form-field, rap-logo
│   ├── states/              loading, empty, error, backend-pending, async-content
│   ├── auth/                can, route-guard, forbidden-state, dev-preview-entry
│   └── charts/              (reserved — empty)
├── hooks/                   use-auth.tsx
├── lib/
│   ├── api/{client.ts,errors.ts,contracts/,services/}
│   ├── auth/{types.ts,token-store.ts}
│   ├── rbac/permissions.ts
│   ├── config/{brand,env,routes,portals,features,dev-preview}.ts
│   └── utils/{cn,client-filters,export-csv}.ts
├── styles/globals.css       All design tokens
├── tests/{unit,integration,e2e}   (empty — no tests written yet)
├── public/  docs/  .env.example  Dockerfile  next.config.ts
```

**`apps/` vs `src/` rule:** `src/app` = routing only (thin server components, metadata, render a
view). `apps/<portal>/` = that portal's feature modules. If a second portal would reuse it →
`components/`, `hooks/`, or `lib/`.

### Path aliases (`tsconfig.json` — longest prefix wins)

`@/apps/*` `@/components/*` `@/hooks/*` `@/lib/*` `@/styles/*` `@/tests/*` and `@/*` → `./src/*`

### Portal registry — **the key extensibility mechanism**

`lib/config/portals.ts` maps a URL segment → navigation + allowed roles + home route. The shared
`Sidebar` derives its navigation from `usePathname()`, so **adding a portal is one registry entry
plus an `apps/<portal>/` module. No shell changes.** A portal switcher appears in the sidebar when
the user can reach more than one.

```ts
PORTALS = { recruiter: {...}, admin: {...} }
portalForPathname(pathname) → PortalDefinition
portalsForRoles(roles) → PortalDefinition[]
```

### Routing

Route groups `(auth)` and `(portal)` don't appear in URLs. Protection is applied **once** in
`src/app/(portal)/layout.tsx` via `<RouteGuard><PortalShell>`. All paths declared in
`lib/config/routes.ts`. Route pages stay thin — metadata + render a client view.

### Authentication

- Access JWT **in memory only** (`lib/auth/token-store.ts`) — never localStorage.
- Refresh token in httpOnly cookie named **`rap_rt`** (checked by `src/middleware.ts` — the name
  must match the backend exactly or users get redirect-looped to `/login`).
- Proactive refresh 60s before expiry + reactive refresh-and-replay on 401.
- **Single-flight refresh guard** — concurrent 401s share one refresh promise. Essential because the
  backend rotates refresh tokens.
- Idle timeout (30 min), cross-tab logout via `BroadcastChannel("rap-auth")`.
- Page reload starts with no access token by design → silent refresh on mount.

### RBAC

`lib/rbac/permissions.ts` — 9 roles, ~40 permission constants, static role→permission map.
Backend sends explicit `permissions[]` on the user; when present it **replaces** the role map.
Gate UI with `<Can permission={...}>`, `useAuth().hasPermission()`, or `RouteGuard`
`requiredPermissions`. **Presentation only — never a security boundary.**

### State management

No Redux/Zustand. Server data = TanStack Query. Session = `AuthProvider` context. Theme =
next-themes. Filters/search/tabs = local `useState`. Access token = module closure.

Query defaults (`components/shared/providers.tsx`): `staleTime` 60s, `gcTime` 5min,
`refetchOnWindowFocus: false`, retry ×2 **except** never on `not_implemented`/`service_unavailable`.

### API layer

```
Component → useQuery/useMutation → service (Zod-validated) → apiClient → backend
```

- Components never call `fetch`.
- Services never return unvalidated data.
- `apiClient` alone knows about tokens, refresh, and status codes.
- `NEXT_PUBLIC_API_BASE_URL` empty ⇒ every call short-circuits to `ServiceUnavailableError` and
  screens render `BackendPendingState`.

### Design system

Tokens in `styles/globals.css`, three layers: raw brand palette (`--rap-*`) → semantic
(`--primary`, `--muted-foreground`) → Tailwind utilities. **Always consume the semantic layer.**

Brand: Midnight `#0A0F1C` · Royal `#0F172A` · Teal `#0EA5A5` (primary/interactive) · Emerald
`#10B981` · **Gold `#F5C542` (accent/CTA)** · Ivory `#F7F7F2`. Status: New=blue, In Progress=gold,
Shortlisted=teal, Rejected=coral.

Type: **Poppins** headings / **Inter** body. Body 16px mobile → 14px from `md` (accessibility floor

- prevents iOS input zoom). Light-first with full dark mode.

> **Do not "simplify"** `styles/globals.css` font declarations back to `var(--font-sans)`. Tailwind
> v4's `@theme inline` tokens are inlined into utilities and are **not** reliably readable as CSS
> custom properties — that silently fell back to the system font. It references
> `var(--font-inter)` / `var(--font-poppins)` directly on purpose.

---

## 4. Backend integration

### Conventions

- Base URL `http://localhost:4000/api/v1`. `/health` is **outside** the prefix.
- Auth: `Authorization: Bearer <accessToken>`; every request sends `credentials: "include"`.
- Timestamps ISO 8601 UTC — validated with Zod `.datetime()`.
- Nullable fields must be **present and `null`**, not omitted.
- List endpoints return a **bare array** (+ `X-Total-*` headers). The paginated envelope
  (`paginatedSchema`) exists in code but is unused pending a coordinated cutover.
- Unknown extra fields are ignored by Zod → additive backend changes are safe.

### NestJS quirks that have bitten us

1. **`whitelist: true`, `forbidNonWhitelisted: false`** — unknown query params are **silently
   stripped**, so an unsupported filter looks like it works and does nothing.
2. **Empty string ≠ absent.** `?status=` is a _present_ value; `@IsEnum` rejects it with 400.
   `lib/api/client.ts` therefore drops empty/whitespace-only strings when building query strings.
   **Never undo this.**
3. **Dual status fields.** `Submission`/`Requirement` expose both `status` (simplified,
   recruiter-facing) and **`domainStatus`** (the real workflow state machine). Operations keys off
   `domainStatus`.
4. `@IsISO8601()` on analytics `from`/`to` — presets like `"30d"` are rejected.
5. `/interviews?status=` is the interview **state** enum, not a time scope.

### Error contract

Backend returns `{message, code, statusCode, traceId, errors[]}`. `lib/api/errors.ts` normalises
everything to an `ApiError` with a `kind`, so components branch on meaning. `errors[]` is bound to
form fields via `setError`. `traceId` is surfaced in `ErrorState`.

### Contract mismatches found and fixed (do not regress)

| #   | Issue                                                                                                                | Fix                                                                               |
| --- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| 1   | Empty query params → 400 on 4 screens                                                                                | `buildUrl` drops empty strings                                                    |
| 2   | Reports sent `from=30d`                                                                                              | `rangeToIsoFrom()` → ISO, truncated to start-of-day                               |
| 3   | Requirement status enum drift (had `INTERVIEWING`/`FILLED`; missing `ASSIGNED`/`ACCEPTED`/`SHORTLISTED`/`CANCELLED`) | Aligned to backend exactly                                                        |
| 4   | Filters rendered but never sent                                                                                      | `priority`, `source`, `workAuthorization` now forwarded                           |
| 5   | Interview tabs sent `status=upcoming`                                                                                | Scope filtered client-side on `scheduledAt`                                       |
| 6   | Infinite refetch loop → 429                                                                                          | `new Date()` in render entered the query key. `useMemo` + start-of-day truncation |
| 7   | **Role enum drift — frontend had 6 roles, backend has 9**                                                            | Added `RESOURCE_MANAGER`, `ACCOUNT_MANAGER`, `AUDITOR`                            |
| 8   | Audit `success` omitted on 13/20 rows                                                                                | Schema defaults absent → `true`                                                   |

> **Lesson:** any value derived from "now" that reaches a TanStack query key must be **quantised**,
> or you get a silent request storm rather than an error.

### Backend maturity (as of 2026-07-29 — pre-update)

23 controllers, 140 routes, strong RBAC and DTO validation — but **no database** (13 in-memory
repositories), no queue/cache/event bus/scheduler/WebSockets, and no AI integration. Full analysis
in `13-backend-gap-analysis.md`. **Data does not survive a backend restart.**

---

## 5. Reusable component library

**Search this list before creating anything.**

### `components/states/` — the four-state system (most important)

| Component                       | Use                                                                                     |
| ------------------------------- | --------------------------------------------------------------------------------------- |
| `AsyncContent<T>`               | Single decision point. Order: pending → **backend-pending** → error → empty → children. |
| `BackendPendingState`           | UI built, endpoint doesn't exist. Not an error, not empty.                              |
| `EmptyState`                    | Request succeeded, returned nothing.                                                    |
| `ErrorState`                    | Failure; shows `traceId`, retry when retryable.                                         |
| `LoadingRows/Cards/Chart/Table` | Skeletons shaped like the real content.                                                 |

### `components/shared/`

- **`DataTable<TRow>`** — headers + pagination chrome always render; only the body swaps state.
  `DataColumn` supports `hideOnMobile` (hidden below `lg`).
- **`DataToolbar`** — search + filters + active-filter chips + clear-all.
- **`PageHeader`** — title/description/actions. Every portal screen starts with one.
- `AppProviders`, `FormField`, `RapLogo`.

### `components/ui/`

`Button` (variants primary/secondary/tertiary/ghost/text/destructive/outline; `loading` prop) ·
`Card` · `Badge` + **`StatusBadge`** (colour + dot + label — never colour alone) · `Input`
(`invalid`) · `Label` (`required`) · `Select` (native, styled) · `Table` · `Avatar` · `Tabs` ·
`Skeleton` · **`Dialog`** (+`DialogBody` scroll region) · `Textarea`

### `components/auth/`

`Can` (permission/anyOf/allOf/role/fallback) · `RouteGuard` · `ForbiddenState` · `DevPreviewEntry`

### `lib/utils/`

`cn()` · `matchesSearch()` / `matchesInterviewScope()` / `rangeToIsoFrom()` · `downloadCsv()`

### Added 2026-07-30

| Component                                    | Purpose                                                            |
| -------------------------------------------- | ------------------------------------------------------------------ |
| `components/ui/dialog.tsx`                   | Radix modal + `DialogBody` scroll region so footers stay visible   |
| `components/ui/textarea.tsx`                 | Multi-line input                                                   |
| `components/shared/form-field.tsx`           | Label + control + error/hint, aria wired                           |
| `components/shared/stat-tile.tsx`            | KPI tile: icon + value + trend delta (+ arrow, never colour alone) |
| `components/shared/ai-copilot-card.tsx`      | AI presence. Renders honestly when agents are offline.             |
| `components/shared/ai-sourcing-progress.tsx` | 9-step sourcing stepper — reusable by Operations/AM                |
| `lib/utils/req-id.ts`                        | REQ_ID ↔ backend reference mapping (§11.1)                         |
| `lib/utils/export-csv.ts`                    | RFC-4180 CSV + Excel BOM                                           |
| `lib/utils/client-filters.ts`                | `matchesSearch`, interview scope, report ranges                    |
| `lib/config/features.ts`                     | AI feature flags — all `false`                                     |
| `lib/config/portals.ts`                      | Portal registry (§3)                                               |

### Anticipated next shared component

**`TimelineList`** for `/submissions/:id/timeline` — needed by Operations, Candidate, and Account
Manager. Build it in `components/shared/`, not inside a portal.

---

## 6. Development principles

1. **Backend-first.** Audit the backend before designing any UI. Never invent an endpoint.
2. **Reuse before creation.** Search the shared library first; extend before adding.
3. **No mock infrastructure.** No MSW, no fake users, no seed data. Absent data → real UI states.
4. **Contracts before endpoints.** Every response parsed through Zod; drift fails loudly at the
   boundary.
5. **Validate against the live API.** Never assume; run it and check the network tab.
6. **Four states everywhere** — loading, empty, error, backend-pending.
7. **Backend is the authority on access.** Client RBAC is presentation only.
8. **Strict TypeScript.** `noUncheckedIndexedAccess`, `noUnusedLocals` on. Build fails on type/lint
   errors.
9. **Don't build placeholders for missing backend features.** Exclude them and document why.
10. **The repo structure is fixed.**

### Gates before any PR

`npm run typecheck` · `npm run lint` · `npm run format:check` · `npm run build` — all four must pass.

> **Never run `npm run build` while `npm run dev` is running in the same directory** — the build
> clears `.next/` and the dev server starts throwing ENOENT.

### Development preview mode

`NEXT_PUBLIC_DEV_PREVIEW=true` (development only) bypasses auth so protected screens are reachable
without a backend. Issues **no JWT**, stubs **no API**, invents **no data** — panels still show
`BackendPendingState`. Stripped from production builds by aliasing
`lib/config/dev-preview.ts`, `components/layout/dev-preview-banner.tsx`,
`components/auth/dev-preview-entry.tsx` to `.stub` files in `next.config.ts` (both webpack and
Turbopack). Enabling it in a production build is a **hard build failure**.

> A `process.env.NODE_ENV` guard alone does **not** remove code — bundlers don't constant-fold an
> exported binding across module boundaries. Verified by grepping `.next/`. Use the alias mechanism
> for any new dev-only module.

---

## 7. Portal roadmap

| Order | Portal             | Status             | Gate                                                                           |
| ----- | ------------------ | ------------------ | ------------------------------------------------------------------------------ |
| —     | Recruiter          | ✅ Done            | —                                                                              |
| 1     | Administrator      | ✅ Done            | —                                                                              |
| 2     | **Operations**     | Audit ✅, build ⬜ | Usable now for review-queue/assignment/pipeline; SLA & escalation need backend |
| 3     | Recruiting Manager | ⬜                 | Blocked: team model, per-recruiter metrics, `RECRUITING_MANAGER` role          |
| 4     | Account Manager    | ⬜                 | Blocked: `Account` entity                                                      |
| 5     | Support            | ⬜                 | Blocked: SLA rules, routing, KB CRUD                                           |
| 6     | Candidate          | ⬜                 | Blocked: dashboard aggregate, self-timeline                                    |
| 7     | Executive          | ⬜                 | Blocked: all analytics endpoints                                               |

### Operations Portal — IA already designed

```
Operations
├── Dashboard      analytics:read
├── Review queue   submission:review   ← core: domainStatus === PENDING_RM_APPROVAL
├── Assignments    requirement:assign
├── Pipeline       pipeline:view
└── Workload       requirement:view    (derived, must be labelled as page-level aggregation)
```

Operations is the **quality gate between recruiter and client**:
`recruiter submits → PENDING_RM_APPROVAL → RM approves / requests changes / rejects`.
`RESOURCE_MANAGER` deliberately lacks `submission:client_submit` — that is the Account Manager step.

**Milestones:** (1) contracts + services incl. `domainStatus`/`assignedRecruiterId` ·
(2) portal registration + nav · (3) **review queue + approve/reject/request-changes + timeline** ·
(4) assignments · (5) pipeline monitoring · (6) dashboard + derived workload · (7) live validation.

---

## 8. Known technical debt

### Frontend

| Item                                    | Notes                                                                                        |
| --------------------------------------- | -------------------------------------------------------------------------------------------- |
| Pagination controls render **disabled** | Waiting on the envelope cutover                                                              |
| Client-side search                      | No endpoint supports `search`; only filters the loaded page. Move server-side when available |
| No charts                               | Recharts installed, unused. Dashboard/Reports show text placeholders                         |
| No detail pages                         | `requirements/[id]`, `candidates/[id]`, `requirements/new` declared in routes, not built     |
| No edit/delete/bulk/import              | Backend has the endpoints; UI not wired                                                      |
| No `403`/`404`/`500` pages              | Declared in `routes.ts`                                                                      |
| `tests/` is empty                       | No unit/integration/e2e tests written                                                        |
| Settings profile read-only              | `PATCH /auth/me` not wired                                                                   |
| `enterDevPreview` name in prod bundle   | Provably inert (stub returns null); documented                                               |

### Backend blockers (from `13-backend-gap-analysis.md`)

No database (in-memory only) · no queue/scheduler/event bus · no AI integration · no SLA/escalation
· no team model · no `Account` entity · no analytics beyond one aggregate · notifications have no
real transport · `organizationId` exists but **is not enforced in queries** (tenant isolation gap) ·
MFA modelled but no verification flow.

---

## 9. Session history

### Milestones

1. **Scaffold** — Next 15 pinned (`create-next-app@latest` gave 16), fixed folder structure, strict
   TS, path aliases.
2. **Design system** — brand tokens, Poppins/Inter, light+dark, four-state components.
3. **Auth + RBAC** — JWT/refresh/single-flight, edge middleware, `Can`/`RouteGuard`.
4. **Recruiter Portal** — 8 screens, `DataTable`/`DataToolbar` established.
5. **Documentation** — 11 docs + OpenAPI 3.1 spec generated from the Zod contracts.
6. **Live integration** — 6 frontend bugs found and fixed; backend proven correct.
7. **Write workflows** — 5 modal workflows + CSV export + pipeline transitions.
8. **Administrator Portal** — portal registry introduced; 6 screens.
9. **Operations audit** — capability matrix; `domainStatus` discovery.
10. **Backend gap analysis** — full architecture review; no-database finding.
11. **Write workflows** — 5 modal workflows, CSV export, pipeline stage transitions.
12. **Operations Portal** — dashboard, review queue (approve/reject/request-changes), SLA,
    escalations, workload. Portal registry proved out: one entry, zero shell changes.
13. **Design refresh** — Enterprise Minimalism + AI Premium (§10).
14. **Recruiter v2** — requirement-centric workflow (§11).

### Backend delta observed 2026-07-30

The backend team implemented the gap analysis **almost verbatim** — endpoint paths and permission
names match the spec. Added: `accounts`, `operations` (SLA/escalation/workload), `teams`,
`exports`, `ai-jobs`, and `empty-query.middleware.ts` (which fixes contract drift #1 at source).
25 → 30 controllers, 147 → 195 routes.

**Still missing:** no Prisma/ORM, no queue, no Redis, no scheduler, no event bus. 18 dependencies.
**Persistence remains the open P0 — data still dies on restart.**

> **Snapshot warning.** A zip handed over as "the updated backend" was _older_ than a folder
> already on disk (25 vs 30 controllers). Always verify controller/route counts against this
> document before building. The authoritative source was
> `~/Downloads/RAP_Backend 2/RAP_Backend`.

### Architecture decisions worth remembering

- `src/app` = routing, `apps/<portal>/` = features (user-confirmed).
- Portal registry so the shell serves every portal without knowing about any.
- Dev preview mode must be _aliased out_, not flag-guarded.
- Native `<select>` over a Radix listbox — correct a11y everywhere, platform picker on mobile.
- Stage **advance button** rather than drag-and-drop — keyboard accessible, touch-friendly, maps 1:1
  to `PATCH /pipeline/:id/stage`.
- Board-level pending state on the kanban, not per column — it's one query; six notices implied six
  failures.
- Settings panels that genuinely work (theme, Access tab) actually work — faking a pending state for
  a working client feature is its own kind of lie.

### Lessons learned

1. **Empty strings are values.** `?status=` breaks NestJS enum validation.
2. **Quantise anything derived from `now`** before it reaches a query key.
3. **Enum drift is silent and total** — one unknown role failed an entire list.
4. **`NODE_ENV` guards don't remove code.** Verify by grepping the build output.
5. **Check React state asynchronously.** Twice concluded a dialog was broken when it was working —
   state hadn't flushed.
6. **Don't `rm -rf .next` while the dev server runs.**
7. **Audit before building.** The `domainStatus` discovery would have produced an empty Operations
   review queue built on the wrong field.
8. **httpOnly cookies cannot be cleared by the client.** A stale one plus a middleware that trusts
   its mere existence produces an infinite redirect loop and a blank screen (§12).
9. **Glass is an accent, not a material.** Two utilities, nothing else. Tables never (§10).
10. **Never fake the thing the product is selling.** An invented "96% AI confidence" costs more
    trust than an honest "not connected yet" — and honest states cost nothing to replace later.
11. **Verify which snapshot you were handed.** Count controllers and routes before you build.

---

## 10. Design language — "Enterprise Minimalism + AI Premium" (2026-07-30)

A design review scored the UI 9.0/10 and set the governing ratio. **Internalise this — it is the
single most load-bearing aesthetic decision in the product:**

> **80% clean, understated enterprise interface · 20% premium polish.**
> Glass **accents**, not a glass UI. Flip that ratio and the product loses the trust and
> efficiency recruiters need for an eight-hour day.

### The glass rule — non-negotiable

There are exactly **two** glass utilities in the codebase, both in `styles/globals.css`:

| Utility       | Used by                                                 | Never used by                               |
| ------------- | ------------------------------------------------------- | ------------------------------------------- |
| `.glass-bar`  | The top navbar. Nothing else.                           | —                                           |
| `.glass-card` | Dashboard KPI tiles, AI Copilot card, sourcing progress | **Tables, inputs, sidebars, list surfaces** |

Tables must stay opaque — dense recruiter work needs solid backgrounds to stay readable. The rule
is written into the CSS comment so it survives this document.

### Tokens added (`styles/globals.css`)

```
--shadow-xs/sm/md/lg     soft + wide + low-alpha (0 4px 12px rgba(15,23,42,.05))
--ease-out               cubic-bezier(.22, 1, .36, 1)
--dur-fast/base/slow     150ms / 190ms / 220ms
--glass-bg/-border       rgba(255,255,255,.72) / .45      (dark variants defined too)
--glass-card-bg/-border  rgba(255,255,255,.68) / .55
--glass-blur             18px
```

Utility classes: `.glass-bar` `.glass-card` `.lift` `.nudge` `.nav-active` `.sidebar-surface`
`.ai-glow` `.ai-pulse`

### Applied changes

- **Background** — 4-stop vertical wash (`#FFF → #F4F7FB`) + ~2.8% inline-SVG noise, `fixed`.
- **Sidebar** — `#0F172A → #111827` gradient; active item is a **teal→cyan gradient with glow**;
  hover nudges `translateX(3px)`.
- **Tables** — hover `#F8FBFD`; selection is a **4px left rule**, never a full-row repaint.
- **Status pills** — 10% tint, **rings removed**.
- **Typography** — H1 `2.5rem / 800 / -0.02em`. Icons 16 → 18px. Buttons lift `-1px` on hover.

### Motion

One scale, everywhere: 150/190/220ms with `--ease-out`. Nothing snaps. `prefers-reduced-motion`
is honoured globally — no per-component handling needed.

### AI presence — the personality layer

The review's sharpest note: _"You're building a Recruitment Automation Platform but I don't feel
AI. I should."_ Two components answer it:

- **`components/shared/ai-copilot-card.tsx`** — gradient icon, ambient wash, pulsing sparkle,
  optional confidence readout.
- **`components/shared/ai-sourcing-progress.tsx`** — 9-step stepper with % bar.

> **Both render honestly.** The copilot says _"Standing by — agent service not connected yet"_
> rather than the mocked "18 resumes analyzed · 96% confidence" from the review. Fabricating those
> numbers breaks the no-mock-data rule, and a recruiter who is burned by a fake confidence score
> once will never trust a real one. Both take props — when the agents service connects, they fill
> in with **zero** code changes.

### Deferred from the review

§10 charts (Recharts installed, unused — now the most visible gap) · §11 candidate hover actions ·
§12 richer pipeline cards · ⌘K key binding · lower dashboard rows.

---

## 11. Recruiter Portal v2 — the requirement-centric workflow (2026-07-30)

**This replaced the generic candidate-management model and is now the product's core mental
model.** RAP is no longer "a list of candidates"; each requirement is an isolated recruitment
workspace.

```
Client sends JD → Requirements → + Add Requirement → system assigns REQ_ID
      → click the requirement name → its dedicated candidate workspace
      → Run AI Sourcing → candidates saved under that REQ_ID only
```

### 11.1 REQ_ID — display format vs backend reality

The spec mandates `RQ-YY-NNNNNNN`. The backend issues `REQ-YYYY-NNNN` on `Requirement.reference`
and **we do not change the backend**. `lib/utils/req-id.ts` is the single bidirectional mapping:

```
backend reference   REQ-2026-0001
public / routed     RQ-26-0000001

toPublicReqId()     reference  → public id
toBackendReference() public id → reference
matchesReqId()      resolve a URL param against a requirement
```

Display, routing, search, and export **all** use the public form, so the address bar agrees with
what a recruiter quotes out loud. Unrecognised formats pass through untouched rather than being
mangled. When the backend adopts the format natively, `toPublicReqId()` becomes identity and
nothing else changes.

### 11.2 What was built

| Area               | Change                                                                                                         |
| ------------------ | -------------------------------------------------------------------------------------------------------------- |
| Requirements table | Dedicated **`REQ_ID` first column** (mono). ID removed from under the title. Own `Client` column.              |
| Navigation         | Requirement name is a `Link`; hover reveals a sliding chevron                                                  |
| Route              | `/recruiter/candidates/[reqId]` — one dynamic route, one component                                             |
| Component          | `apps/recruiter/components/requirement-workspace-view.tsx` serves **every** requirement                        |
| Header             | `RQ-26-0000001` → **title** → "Requirement from {client} · {location} · {n} openings" + status/priority badges |
| Breadcrumb         | `Requirements › RQ-26-0000001 › Candidates` + `← Back to Requirements`                                         |
| Empty state        | "No candidates have been sourced yet" + single **Run AI Sourcing** action                                      |
| Sourcing           | Requirement-aware; 9-step stepper (not a spinner)                                                              |
| Candidate table    | REQ_ID · Candidate · AI Match · Experience · Location · Work Auth · **Email** · **Phone** · Status             |
| Search             | Requirements search matches REQ_ID; candidate search scoped **within** the requirement                         |
| Export             | `candidates-RQ-26-0000001.csv`, REQ_ID stamped on every row                                                    |
| URLs               | Shareable — opening the link restores the whole workspace                                                      |

**Sidebar is unchanged and must stay unchanged.** One `Requirements` item and one `Candidates`
item regardless of whether there are 5 or 5,000 requirements. Never add a nav entry per
requirement.

### 11.3 ⚠️ Data isolation is NOT yet real — read before demoing

The workflow spec (§12 of the change request) requires each REQ_ID to own its candidates.
**The backend has no requirement→candidate relationship.** `GET /candidates` returns a flat global
pool with no `requirementId`, and no `GET /requirements/:id/candidates` exists.

**Every workspace therefore renders the same candidate pool.** The UI is complete and correct —
header, scoping, export, REQ_ID stamping all work — but the data source is global.

This was left visibly true rather than faked by filtering on an arbitrary field, which would have
looked right and been wrong.

**Backend ask (either is fine):**

```
GET /requirements/:id/candidates       → Candidate[]      ← preferred
GET /candidates?requirementId=RQ-…     → Candidate[]
plus `requirementId` on the Candidate DTO
```

When either lands, **one `useQuery` call changes** in `requirement-workspace-view.tsx`. The
comment marking the exact spot is already in the file.

### 11.4 Not yet wired

Requirement context does **not** yet flow into Pipeline / Submissions / Interviews / Offers —
those still show global data. The intended end state is that every downstream page inherits the
active REQ_ID.

---

## 12. Auth: stale-cookie redirect loop (fixed 2026-07-30)

Found while testing. Severity: **blank white screen, no error**.

```
POST /auth/refresh → 401   (backend restarted, in-memory sessions wiped)
but the httpOnly rap_rt cookie still exists in the browser
  → middleware sees cookie  → /login redirected to /dashboard
  → RouteGuard cannot refresh → redirects to /login
  → middleware bounces back           ⟳  infinite loop
```

Because the cookie is httpOnly the client **cannot** delete it. This hits real users on any
backend restart, signing-key rotation, or session revocation.

**Frontend fix applied:** `RouteGuard` and the session-expired handler redirect to
`/login?expired=1`; `src/middleware.ts` lets the sign-in page through when that flag is present.

**Proper backend fix (still outstanding):** `POST /auth/refresh` should send
`Set-Cookie: rap_rt=; Max-Age=0` on a 401 so the dead cookie is cleared at source.

---

## 13. Dialog scrolling — the flex chain must be unbroken (fixed)

**Symptom:** on a normal-height screen the Save/Add button in _New requirement_ and _Add candidate_
was unreachable — the dialog overflowed the viewport and could not be scrolled. Only zooming the
browser to ~50% revealed the footer.

**Root cause:** a `<form>` sat between `DialogContent` and `DialogBody`. `DialogContent` is
`flex flex-col` with a max-height, and `DialogBody` is `flex-1 min-h-0 overflow-y-auto` — but a
plain `<form>` is not a flex item **and** not a flex container, so the height constraint stopped at
the form. `flex-1` and `overflow-y-auto` on the body then had nothing to resolve against, the body
grew to its natural height, and the footer was pushed outside `overflow-hidden`.

**Fix:** `components/ui/dialog.tsx` exports **`DialogForm`**:

```tsx
<form className="flex min-h-0 flex-1 flex-col" />
```

**Rule — do not break this:** any element between `DialogContent` and `DialogBody` must carry
`flex min-h-0 flex-1 flex-col`. Use `DialogForm` for forms; never a bare `<form>`. A single
non-flex wrapper anywhere in the chain reintroduces the bug, and it only shows on short viewports.

`min-h-0` is the non-obvious half: flex items default to `min-height: auto`, which refuses to
shrink below content size, so `overflow-y-auto` never engages without it.

**Verified** at viewport heights 820 / 560 / **400** px: body scrollable, scroll reaches the
bottom, footer pinned and fully visible in every case.
