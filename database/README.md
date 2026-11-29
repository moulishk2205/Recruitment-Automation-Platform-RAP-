# RAP_DB — Portable Database Package

The **system-of-record database** for the RAP (Recruitment Automation Platform),
packaged so any team (Frontend, Backend, Database, Integration) can **recreate,
connect to, and work with the RAP database independently** — without cloning the
full backend or frontend repositories.

- **Engine:** PostgreSQL 16
- **ORM / migration tool:** Prisma 5
- **Contents:** schema, all migrations, bootstrap-login seed, Docker config, docs, ERD, init scripts

> This package is the **source** of the database (schema + migrations + seed), not a
> copy of a running server. PostgreSQL has no single portable data file — you recreate
> the database from these files with the steps below.
>
> **There is no demo or mock data.** The seed only creates the bootstrap login
> accounts (§9). Every requirement, candidate, account and other business record
> comes from real use of the platform — a fresh database is intentionally empty.

---

## 1. What's in here

```
RAP_DB/
├── README.md                     ← you are here
├── CHANGELOG.md                  ← dated schema changes for review
├── package.json                  ← standalone (prisma + ts-node only)
├── tsconfig.json
├── docker-compose.yml            ← local PostgreSQL 16 (port 5433)
├── .env.example                  ← env template (NO real secrets)
├── .gitignore
├── prisma/
│   ├── schema.prisma             ← the schema (36 models)
│   ├── seed.ts                   ← bootstrap login accounts only (no business data)
│   └── migrations/               ← ordered SQL migrations (source of truth)
│       ├── 20260816061143_init/
│       ├── 20260816112658_add_sourcing_request/
│       ├── 20260816113000_align_recruiterprofile_vendor/
│       ├── 20261014120000_add_candidate_provenance/
│       └── migration_lock.toml
├── sql/
│   └── rap-database-schema.sql   ← whole schema as ONE plain-SQL file (no Prisma needed)
├── scripts/
│   ├── init-db.sh                ← one-command setup (macOS/Linux/Git-Bash)
│   └── init-db.ps1               ← one-command setup (Windows PowerShell)
└── docs/
    ├── CONNECTION.md             ← connection string + what the backend expects
    ├── SCHEMA.md                 ← every table, field, relationship, constraint
    └── ERD.md                    ← entity-relationship diagrams (Mermaid)
```

---

## 2. Prerequisites

| Tool | Version | Why |
|------|---------|-----|
| Docker (Desktop/Engine) | any recent | runs local PostgreSQL 16 |
| Node.js | **≥ 18.18** | runs Prisma CLI + seed |
| npm | ≥ 9 | installs Prisma |

> Have your own PostgreSQL already (shared/staging/cloud)? You don't need Docker —
> skip it and point `DATABASE_URL` at your server (see [docs/CONNECTION.md](docs/CONNECTION.md)).

---

## 3. Initialize from scratch (one command)

```bash
# macOS / Linux / Git-Bash
bash scripts/init-db.sh
```

```powershell
# Windows PowerShell
powershell -ExecutionPolicy Bypass -File scripts\init-db.ps1
```

This copies `.env.example → .env`, starts Postgres, installs deps, applies **all
migrations**, and runs the **seed**, which creates the bootstrap login accounts.
When it finishes you have an empty RAP database you can sign in to.

### Or step by step

```bash
cp .env.example .env          # 1. create your env file (edit if needed)
docker compose up -d          # 2. start PostgreSQL 16 on localhost:5433
npm install                   # 3. install Prisma + ts-node, generate client
npm run db:deploy             # 4. apply all migrations (creates every table)
npm run db:seed               # 5. create the bootstrap login accounts
```

Verify:

```bash
npm run db:studio             # opens Prisma Studio (browse tables in the browser)
```

You should see the 7 bootstrap users in `User` and every other table empty.

---

## 4. Connect to it

Default local connection string (from `.env.example`):

```
postgresql://rap:rap@localhost:5433/rap?schema=public
```

| Setting | Value |
|---------|-------|
| Host | `localhost` |
| Port | `5433` (mapped to the container's 5432) |
| Database | `rap` |
| User / Password | `rap` / `rap` *(local dev only — change for shared DBs)* |
| Schema | `public` |

Full details, and exactly what the RAP **backend** expects, are in
[docs/CONNECTION.md](docs/CONNECTION.md).

---

## 5. Common tasks

| Command | Purpose |
|---------|---------|
| `npm run db:up` | start PostgreSQL (docker compose up -d) |
| `npm run db:down` | stop PostgreSQL (keeps data volume) |
| `npm run db:deploy` | apply existing migrations (CI/prod-safe, no prompts) |
| `npm run db:migrate` | create + apply a new migration from schema changes (dev) |
| `npm run db:seed` | create any missing bootstrap login accounts (idempotent; never deletes or overwrites) |
| `npm run db:reset` | **drop → re-migrate → re-seed** (clean slate — destroys all data) |
| `npm run db:studio` | browse/edit data in Prisma Studio |
| `npm run db:generate` | regenerate the Prisma client |
| `npm run db:validate` | validate `schema.prisma` |

---

## 6. Two ways to recreate the schema

1. **Prisma migrations (recommended)** — `npm run db:deploy`. Versioned, ordered,
   reproducible; this is the source of truth.
2. **Plain SQL** — `sql/rap-database-schema.sql` is the entire schema (all 36 tables,
   indexes, unique constraints) as one file. Apply it directly to any PostgreSQL with
   no Node/Prisma:
   ```bash
   psql "postgresql://rap:rap@localhost:5433/rap" -f sql/rap-database-schema.sql
   ```
   (Schema only — run the seed separately for the bootstrap login accounts.)

---

## 7. Versions & compatibility

| Component | Version | Notes |
|-----------|---------|-------|
| PostgreSQL | **16** (alpine image) | uses arrays + JSON; PostgreSQL ≥ 14 works |
| Prisma | **5.22.x** | `schema.prisma` + migrations authored against this |
| Node.js | **≥ 18.18** | Prisma 5 requirement |
| Provider | `postgresql` | see `datasource db` in `schema.prisma` |

---

## 8. Design conventions (read before extending)

- **Primary keys:** `String` UUIDs (`@default(uuid())`), except `NotificationPreference`
  (keyed by `userId`) and `TeamMember` (composite `[teamId, userId]`).
- **Foreign keys are application-enforced.** Cross-entity links are **indexed scalar
  columns** (e.g. `Candidate.requirementId`), *not* DB-level `FOREIGN KEY` constraints.
  This is deliberate — it keeps migrations and seeding order-independent. Referential
  integrity and status transitions are enforced in the backend service layer.
- **Enums are stored as `String`** (e.g. `status`, `priority`, `role`) to match the rich
  domain vocabularies without DB-enum drift. Allowed values are listed in
  [docs/SCHEMA.md](docs/SCHEMA.md).
- **Value objects are `Json`** (e.g. `references`, `timeline`, `lineItems`, `feedback`).
- **Lists are native Postgres arrays** (`String[]`, e.g. `skills`, `roles`, `tags`).
- **No DB extensions, triggers, or stored functions.** Nothing to install beyond a
  standard PostgreSQL 16.
- **Timestamps:** `createdAt`/`updatedAt` on mutable tables (`@default(now())` /
  `@updatedAt`). Some date-like business fields are stored as ISO `String`
  (e.g. `startDate`, `workAuthExpiry`); true event timestamps use `DateTime`.

---

## 9. Security notes

- `.env.example` contains **local dev defaults only** (`rap`/`rap`). For any shared,
  staging, or production database use strong unique credentials and **never commit**
  the real `.env` (it's git-ignored).
- The seed creates only these bootstrap login accounts, all with the password
  `Passw0rd!23` (bcrypt-hashed in the seed). Change it on any shared, staging or
  production database — re-running the seed does not reset it.

  | Email | Role |
  |-------|------|
  | `super.admin@spairotech.com` | SUPER_ADMIN |
  | `admin@spairotech.com` | ADMIN |
  | `recruiter@spairotech.com` | RECRUITER |
  | `rm@spairotech.com` | RESOURCE_MANAGER |
  | `am@spairotech.com` | ACCOUNT_MANAGER |
  | `support@spairotech.com` | SUPPORT |
  | `auditor@spairotech.com` | AUDITOR |

  Employer and candidate users are created through the app (`POST /users`) for
  real organizations and people; none are seeded.
- Candidate PII fields (`ssnLast4`, contact info) and document contents should be
  encrypted at rest before any production use.

---

## 10. What is intentionally NOT included

- ❌ The `rap_pgdata` Docker volume / PostgreSQL binary or cluster files (not portable —
  recreate via migrations + seed instead).
- ❌ Real credentials, API keys, tokens, or secrets.
- ❌ Frontend or backend application source code (only what the DB needs).

---

## 11. Handoff notes for other teams

- **Backend team:** point the backend's `DATABASE_URL` here and set
  `PERSISTENCE_DRIVER=prisma`. The backend already ships matching Prisma adapters —
  see [docs/CONNECTION.md](docs/CONNECTION.md).
- **Frontend / Integration teams:** run `bash scripts/init-db.sh` for an empty local
  database with the bootstrap login accounts; create requirements and source
  candidates through the app. No demo dataset is provided.
- **Database team:** `prisma/schema.prisma` + `prisma/migrations/` are the source of
  truth; `sql/rap-database-schema.sql` is the plain-SQL equivalent. See
  [docs/SCHEMA.md](docs/SCHEMA.md) and [docs/ERD.md](docs/ERD.md).
