# Backend Gap Implementation — progress & context

Tracks the work done against `13-backend-gap-analysis.md`. Backend-only, additive, no
structure/architecture change, no frontend edits. In-memory adapters remain the running default
(no Postgres/Redis/LLM required to run); new work follows the same ports so a DB/AI swap stays trivial.

**Project root:** `C:\Users\prane\Downloads\RAP_Backend\RAP_Backend`
**Baseline:** tsc clean · 83/83 tests green.

## Deliberate deviations (to honor "do not change the frontend")
- **Pagination stays bare-array + `X-Total-*` headers.** MD §5.1's `{items,total,page,pageSize}`
  envelope is a breaking change requiring a frontend cutover; we add `search`/`sort` additively and
  keep the response shape the current frontend parses.
- **No live Postgres/Redis/LLM.** Implemented behind the existing ports; Prisma schema provided as a
  deliverable for the DB team (MD §6.2 adapter-swap path).

## Status — ALL DONE & VERIFIED (tsc clean · jest 99/99 · API boots · endpoints 200 live)
### Tier 1 — correctness + security ✅
- [x] Empty-string query validation fix (EmptyQueryMiddleware) — **unblocked all list pages**
- [x] §5.1 search/sort on PaginationQueryDto (already present; bare-array kept)
- [x] §5.2 D1 audit always emits `success`
- [x] §5.2 D2 interviews `scope` (upcoming/today/past) + `mode`, separate from `status`
- [x] Audit log filters + pagination (already present)
- [x] S10 server-side password policy (`IsStrongPassword`)
- [x] S2 per-route auth throttling (`@Throttle`, skip in test env)
- [x] S3 account lockout + audit (LoginAttemptService, exp backoff)
- [x] S4 MFA verify flow end-to-end (MfaChallengeService; opt-in per user)

### Tier 2 — new portal endpoints (in-memory) ✅
- [x] Operations: SLA policies/breaches/workload/escalations (§5.3)
- [x] Recruiting Manager: teams/metrics/recruiter performance + RECRUITING_MANAGER role (§5.4)
- [x] Account Manager: accounts/contacts/metrics + submissions (§5.5)
- [x] Support: PATCH/reopen/internal comments/resolution/priority filter/metrics (§5.6)
- [x] Candidate: dashboard + offers + timeline, self-scoped (§5.7)
- [x] Executive: platform overview/funnel/organizations/revenue/ai-usage/security (§5.8)
- [x] AI infra: AiJob model + prompts + CrewAI dispatch client + usage metrics (§5.9)
- [x] Export: async export job model (§5.10)

### Tier 3 — deliverable ✅
- [x] `docs/persistence-schema.prisma` covering all §6.3 entities (for DB team; NOT wired,
      honors "no structure change"). Full context in `docs/CONTEXT_MEMORY.md`.

## Note
The zip-copied `node_modules` had broken `.bin` shims (so `npm run`/`npx` couldn't find
`ts-node`/`tsc`). Fixed with `npm rebuild`. If it recurs on a fresh copy, run `npm install`.
