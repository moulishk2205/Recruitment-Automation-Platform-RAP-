# Connecting to the RAP Database

## Connection string

```
postgresql://<user>:<password>@<host>:<port>/<database>?schema=public
```

Local default (matches `docker-compose.yml` + `.env.example`):

```
postgresql://rap:rap@localhost:5433/rap?schema=public
```

| Parameter | Local default | Where it's set |
|-----------|---------------|----------------|
| host | `localhost` | your machine (Docker publishes the port) |
| port | `5433` | `docker-compose.yml` → `${POSTGRES_PORT:-5433}:5432` |
| database | `rap` | `POSTGRES_DB` in `.env` |
| user | `rap` | `POSTGRES_USER` in `.env` |
| password | `rap` | `POSTGRES_PASSWORD` in `.env` (**change for shared DBs**) |
| schema | `public` | `?schema=public` in `DATABASE_URL` |

> The container listens on `5432` internally; Docker maps it to **`5433` on the host** to
> avoid clashing with any local PostgreSQL already on 5432. Inside another container on
> the same Docker network, connect to `postgres:5432` instead.

## What the RAP backend expects

The backend selects its persistence layer at runtime from two environment variables:

```bash
PERSISTENCE_DRIVER=prisma        # use this database (vs. "memory" = no DB, in-memory)
DATABASE_URL=postgresql://rap:rap@localhost:5433/rap?schema=public
```

- With `PERSISTENCE_DRIVER=prisma`, every backend repository reads/writes these tables
  through Prisma. The backend ships matching `Prisma*Repository` adapters for all
  entities, so no additional mapping is needed.
- With `PERSISTENCE_DRIVER=memory` (or unset), the backend ignores this database and runs
  on in-memory fixtures — useful for tests/offline dev.

The backend generates its own Prisma client from **the same `schema.prisma`** in this
package. Keep the two schemas in sync (this package is the source of truth).

## Connecting from tools

- **psql:** `psql "postgresql://rap:rap@localhost:5433/rap"`
- **Prisma Studio:** `npm run db:studio`
- **DBeaver / TablePlus / pgAdmin:** host `localhost`, port `5433`, db/user/pass `rap`.

## Using an existing (non-Docker) PostgreSQL

Skip `docker compose`. Create a database + user on your server, then set `DATABASE_URL`
accordingly and run `npm run db:deploy && npm run db:seed`. PostgreSQL ≥ 14 is fine
(this package is authored/tested against **16**).

If your DB user cannot create databases, `prisma migrate dev` needs a shadow database —
set `SHADOW_DATABASE_URL` (see `.env.example`). `prisma migrate deploy` (used by
`db:deploy`) does **not** need one.
