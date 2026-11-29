# RAP — Recruitment Automation Platform (Backend)

NestJS **API / BFF** for RAP, an enterprise US IT-staffing operating system. This
repository owns the **backend only**. The frontend (Next.js), AI agents (CrewAI),
and database (PostgreSQL/Prisma/Redis) live in their own repositories and are
integrated through typed contracts and adapter interfaces defined here.

> **Not a CRUD app.** RAP is a compliance-sensitive, multi-role, workflow-driven
> system: requirement → sourcing → screening → compliance → submission → RM
> approval → client → interview → offer → placement, with audit + notifications
> throughout.

---

## Repository structure (do not rename)

```
backend/
├── apps/
│   ├── api/               NestJS bootstrap application (HTTP surface, global concerns)
│   ├── workflow-service/  Temporal client/worker/activity adapters ONLY
│   └── worker/            Background-job consumers ONLY
├── services/              Domain feature modules + domain logic
│   ├── recruiter/  employer/  candidate/  admin/
│   ├── support/    compliance/ analytics/  sourcing/
├── packages/              Reusable cross-cutting backend packages
│   ├── auth/          JWT, guards, RBAC, decorators, token service, password hasher
│   ├── shared/        enums, state machines, errors, DTOs, mappers, masking, master data
│   ├── logger/        structured, correlation-aware logging + redaction
│   ├── config/        validated, typed configuration
│   ├── notifications/ notification abstraction + provider-neutral payloads
│   └── integrations/  FastAPI/Temporal/S3/email/SMS/calendar/DocuSign/job-portal adapters
├── tests/                 cross-cutting integration & e2e specs
├── docs/                  architecture, API notes, project status
├── scripts/               dev / ops helper scripts
├── .env.example  Dockerfile  package.json  README.md
```

### Module conventions
- **One TypeScript project, path aliases** (`@rap/*`) map to each package/service `src/`.
  Everything typechecks and builds as a single unit — see `tsconfig.json`.
- Each `services/*` folder is a self-contained **NestJS feature module** (module,
  controller(s), application service(s), DTOs, domain, repository interface + dev
  adapter). `apps/api` imports and mounts them; it holds no domain logic.
- Controllers are thin. Business rules live in application/domain services.
- Persistence is behind **repository interfaces**; the database team plugs in Prisma
  adapters later. A development in-memory adapter is provided behind the same interface.

---

## Tech stack

NestJS 10 · TypeScript (strict) · REST · Swagger/OpenAPI · class-validator/-transformer ·
JWT (access + rotating refresh) · Passport · RBAC guards + permission decorators ·
global exception filter · request correlation IDs · structured logging · rate limiting ·
config validation · Jest.

External boundaries (typed adapters, this repo does **not** implement them):
FastAPI AI service · Temporal · PostgreSQL/Prisma · Redis · S3 · email/SMS/calendar/e-sign/job portals.

---

## Quick start (local, no database required)

```bash
# 1. install
npm install

# 2. (optional) configure — the app boots with safe dev defaults if you skip this
cp .env.example .env

# 3. run the API in watch mode
npm run start:dev
# → http://localhost:4000/api/v1        (global prefix)
# → http://localhost:4000/api/v1/docs   (Swagger UI)
# → http://localhost:4000/health        (liveness, unprefixed)
```

`PERSISTENCE_DRIVER=memory` (default) uses in-memory dev adapters, so no Postgres/Redis
is needed to explore the API. Set `PERSISTENCE_DRIVER=prisma` once the database repo's
adapters are wired.

### Connecting the frontend
Point the frontend at this API:

```
NEXT_PUBLIC_API_BASE_URL=http://localhost:4000/api/v1
```

The API is built to the frontend's existing client contract:
- **Success bodies are raw DTOs** (no envelope). List endpoints return **bare arrays**;
  pagination rides in `X-Total-Count` / `X-Page` / `X-Page-Size` / `X-Total-Pages` headers.
- **Errors**: `{ statusCode, code, message, error, traceId, errors:[{field,message,constraints}] }`.
- **Auth**: `Authorization: Bearer <access>` + an httpOnly refresh cookie; `POST /auth/refresh`
  returns `{ accessToken, expiresIn }`. CORS runs with `credentials: true`.

## Scripts

| Script | Purpose |
|--------|---------|
| `npm run start:dev` | API in watch mode (ts-node-dev) |
| `npm run start:api` | API once (ts-node) |
| `npm run start:worker` | background worker process |
| `npm run start:workflow` | Temporal workflow-service process |
| `npm run build` | compile to `dist/` (tsc + tsc-alias) |
| `npm start` | run compiled `dist/` |
| `npm run typecheck` | `tsc --noEmit` across the whole repo |
| `npm run lint` / `lint:fix` | ESLint |
| `npm test` / `test:cov` | Jest unit + integration |
| `npm run test:e2e` | e2e specs |

> **Runtime note:** the API runs under **ts-node**, not tsx/esbuild — esbuild strips
> `emitDecoratorMetadata`, which NestJS dependency injection relies on.

---

## Build progress

See [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md) for the phase-by-phase checklist
and the list of placeholders awaiting the database / AI / frontend teammates.
