# RAP — Recruitment Automation Platform

Full-stack recruitment automation platform for US IT staffing.

| Folder | What it is |
|---|---|
| `frontend/` | Next.js web app |
| `backend/` | NestJS API (owns the AI contract and compliance gate) |
| `database/` | Prisma schema, migrations, SQL, seed |
| `agents/` | Python AI agents / sourcing pipeline |
| `docs/` | Handoff notes |

Each folder has its own README with setup steps. Copy each `.env.example` to `.env` (or `.env.local` for the frontend) and fill in your own keys — real env files are git-ignored.
