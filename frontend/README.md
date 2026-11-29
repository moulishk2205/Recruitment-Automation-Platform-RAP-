# RAP Frontend

**Recruitment Automation Platform** — web application.
_Automate. Accelerate. Acquire the Best._

Next.js 15 (App Router) · React 19 · TypeScript (strict) · Tailwind CSS v4 · TanStack Query

---

## What this repository is

The **frontend** repository of the four-repository RAP platform. It owns every user interface,
and nothing else.

| Repository  | Owns                                                | This repo? |
| ----------- | --------------------------------------------------- | ---------- |
| `frontend/` | UI, portals, dashboards, client-side auth lifecycle | **Yes**    |
| `backend/`  | Business logic, REST APIs, workflow orchestration   | No         |
| `agents/`   | CrewAI agents, matching, parsing, communication     | No         |
| `database/` | PostgreSQL schema, Prisma, Redis, migrations        | No         |

**Version 1 exposes the Recruiter Portal only.** The Employer, Candidate, Admin, and Support
portals reuse the same foundations and are added in later versions.

---

## Current state

The frontend is **complete for v1 and integrated with the NestJS backend** (audited 2026-07-28 —
see [11 · Integration Audit](docs/11-integration-audit.md)).

All eight Recruiter Portal screens render live data: authentication, dashboard, requirements,
candidates, pipeline, submissions, interviews, and reports. There is **no mock data, no MSW, no fake
users, and no simulated responses** anywhere in the repository.

Not yet built: charts, detail pages, write actions (create/assign/transition), and the AI/CrewAI
integration. Those are tracked in the audit's action plan.

Point the app at an API with one variable:

```bash
NEXT_PUBLIC_API_BASE_URL=http://localhost:4000/api/v1
```

When it is unset, every call short-circuits and screens render `BackendPendingState` naming the
endpoint they need. See [Backend Integration](docs/10-backend-integration.md).

---

## Quick start

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open <http://localhost:3000>. With no backend configured you land on the sign-in screen; use
**Continue in Developer Preview** to explore the Recruiter Portal. Full setup in
[Getting Started](docs/01-getting-started.md).

With a backend connected, sign in with one of the bootstrap login accounts (one per internal
role, e.g. `recruiter@spairotech.com`; list and password in
[Context Memory](docs/CONTEXT_MEMORY_V1.md#bootstrap-login-accounts-all-use-passw0rd23)). They
are the only preloaded records: the platform ships with **no demo or sample business data**, so
expect empty screens until recruiters create requirements and sourcing finds real candidates.

### Scripts

| Command             | Purpose                             |
| ------------------- | ----------------------------------- |
| `npm run dev`       | Dev server (Turbopack) on port 3000 |
| `npm run build`     | Production build                    |
| `npm run start`     | Serve the production build          |
| `npm run typecheck` | `tsc --noEmit`                      |
| `npm run lint`      | ESLint                              |
| `npm run format`    | Prettier write                      |

---

## Documentation

| Document                                                           | For                                         |
| ------------------------------------------------------------------ | ------------------------------------------- |
| [01 · Getting Started](docs/01-getting-started.md)                 | New frontend developers — setup, workflow   |
| [02 · Folder Structure](docs/02-folder-structure.md)               | Where code lives and why                    |
| [03 · Design System](docs/03-design-system.md)                     | Brand tokens, typography, theming           |
| [04 · Component Reference](docs/04-components.md)                  | Every shared component and its props        |
| [05 · Routing](docs/05-routing.md)                                 | Route table, groups, guards                 |
| [06 · Authentication](docs/06-authentication.md)                   | Token lifecycle, refresh, sessions          |
| [07 · RBAC & Permissions](docs/07-rbac.md)                         | Roles, permissions, gating                  |
| [08 · API Contracts](docs/08-api-contracts.md)                     | **Backend team** — every endpoint           |
| [09 · State & Data Fetching](docs/09-state-and-data.md)            | Query patterns, the four UI states          |
| [10 · Backend Integration](docs/10-backend-integration.md)         | **Backend team** — how to connect           |
| [11 · Integration Audit](docs/11-integration-audit.md)             | Live backend integration findings + fixes   |
| [12 · Operations Portal Audit](docs/12-operations-portal-audit.md) | Phase 2 backend capability matrix + IA      |
| [13 · Backend Gap Analysis](docs/13-backend-gap-analysis.md)       | **Backend team** — completion specification |
| [`openapi.yaml`](docs/openapi.yaml)                                | **Backend team** — machine-readable spec    |

> **Backend developers:** start at [08 · API Contracts](docs/08-api-contracts.md) and
> [`openapi.yaml`](docs/openapi.yaml). You do not need to read the frontend code.

---

## Architectural commitments

Deliberate, and not to be relaxed without a team decision:

1. **The repository structure is fixed.** It matches the approved architecture diagram. No
   monorepo tooling, no renamed or added application folders.
2. **No mock infrastructure.** Absent data is represented by real UI states, never invented records.
3. **Contracts before endpoints.** Every response is parsed through a Zod schema, so a backend
   contract change fails loudly at the boundary instead of silently deep inside a component.
4. **The backend is the authority on access.** Client-side RBAC hides controls the user cannot
   use; it is never the only check.
5. **Every data surface handles four states** — loading, empty, error, and backend-pending.

---

## Development preview mode

A local-only shortcut that opens protected screens without credentials or a backend. It issues no
token, fabricates no user data, and stubs no API response — data panels still show their pending
state. It is aliased out of production builds entirely, and enabling it in a production build is a
hard build failure. See
[Getting Started → Development preview mode](docs/01-getting-started.md#development-preview-mode).

---

## License

Proprietary — internal use only.
