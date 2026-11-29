# RAP_DB — Changelog

Schema changes made outside the database team, recorded here for review. The
database team owns `prisma/schema.prisma` and `prisma/migrations/`; each entry
names what changed and why so it can be accepted, amended or reverted.

## 2026-10-14 — Seed reduced to bootstrap login accounts (no schema change)

`prisma/seed.ts` no longer wipes the database or loads demo data. The platform
owner decided there is no fake, mock or demo business data anywhere: only
records recruiters create and candidates actually sourced from real sources.

Before, the seed ran `deleteMany` on 27 tables — including real sourced
candidates — and then inserted demo users, accounts, requirements, candidates,
interviews, invoices, tickets, KB articles, SLA policies, a subscription, a team
and vendors. Now it:

- **never deletes anything**, and never touches a row other than the accounts below;
- upserts, by email, the seven `@spairotech.com` role accounts (`usr-super`,
  `usr-admin`, `usr-recruiter`, `usr-rm`, `usr-am`, `usr-support`,
  `usr-auditor`) with their existing ids, roles and password hash. An account
  that already exists is left as it is, so a changed password is not reset;
- no longer creates the demo personas `employer@microsoft.com` /
  `candidate@example.com`, nor the `org-microsoft` subscription and invoices
  that existed only to back them.

Running the new seed against a database that still holds the old demo rows does
**not** remove them; clearing existing data is a separate, deliberate step.
Docs updated: `README.md`, the `docker-compose.yml` comment, the `scripts/init-db.*`
messages and the `package.json` description.

## 2026-10-14 — Candidate provenance (needs RAP_DB owner review)

Migration: `prisma/migrations/20261014120000_add_candidate_provenance/`

Added to `Candidate` (additive; existing rows get `NULL` / `'[]'`):

| Column | Type | Meaning |
|--------|------|---------|
| `sourceUrl` | `TEXT NULL` | Exact page the person was found on (HN comment, GitHub profile). `NULL` for files. |
| `sourcedAt` | `TIMESTAMP(3) NULL` | When RAP retrieved it from the primary source. |
| `provenance` | `JSONB NOT NULL DEFAULT '[]'` | One entry per contributing source: `{ source, sourceCandidateId, sourceUrl, retrievedAt, method, evidence }`. |

Why: sourcing now covers Hacker News "Who wants to be hired?" threads, the GitHub
REST API and a resume inbox (`HACKER_NEWS`, `GITHUB`, `EMAIL_INBOX`, plus manual
Dice/Monster downloads as `DICE`/`MONSTER`). Recruiters must be able to see where
and when each person was found, and the backend needs stable identity keys —
`(source, sourceCandidateId)` and `sourceUrl` — so re-running sourcing refreshes
people instead of duplicating them.

Also updated: `sql/rap-database-schema.sql` (regenerated with
`prisma migrate diff --from-empty`), `docs/SCHEMA.md`, `docs/ERD.md`.

For review:

- **No new index.** Dedup lookups are always scoped by `requirementId` (already
  indexed), so the per-requirement row set is small. If cross-requirement lookups
  on `provenance` are added later, a GIN index (`jsonb_path_ops`) is the fit.
- **`linkedin` semantics tightened** (documentation only): it holds linkedin.com
  URLs only; other profile URLs live in `sourceUrl` / `provenance`.
- **`seed.ts` unchanged.** Seeded candidates keep `provenance = []`.
