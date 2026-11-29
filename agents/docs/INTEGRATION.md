# RAP Backend ↔ AI Service Integration Contract

This document is the agreement between the NestJS backend and the FastAPI AI
service. The **backend is the source of truth**: every path, header and field
below was derived from code already shipped in `RAP_Backend`, not invented here.

Authoritative backend sources:

| Concern | File |
| --- | --- |
| Typed contracts | `packages/integrations/src/ai/ai-service.contracts.ts` |
| HTTP adapter (paths, headers) | `packages/integrations/src/ai/http-ai-service.client.ts` |
| Transport (timeout, retry) | `packages/integrations/src/http/http-client.ts` |
| Configuration | `packages/config/src/environment.validation.ts` |
| Domain enums | `packages/shared/src/enums/recruitment.enums.ts` |

---

## 1. Transport

```
POST {AI_SERVICE_BASE_URL}/v1/<endpoint>
```

| Property | Value |
| --- | --- |
| Method | `POST` (all eight endpoints) |
| Content type | `application/json` |
| Auth header | `authorization: Bearer <AI_SERVICE_API_KEY>` |
| Correlation header | `x-request-id` |
| Timeout | `AI_SERVICE_TIMEOUT_MS` (default 15000) |
| Retries | `AI_SERVICE_MAX_RETRIES` (default 2), on TIMEOUT / NETWORK / 5xx |

> **The backend's own `api/v1` global prefix does not apply here.** That prefix is
> inbound-only. The AI service mounts its routes directly under `/v1`, so with
> `AI_SERVICE_BASE_URL=http://localhost:8000` the full URL is
> `http://localhost:8000/v1/parse-requirement`.

When `AI_SERVICE_BASE_URL` is empty the backend's client is *unconfigured* and
every call raises a structured `NOT_CONFIGURED` error. Callers already degrade
gracefully — `SourcingService.generateBooleanSearch` falls back to a
deterministic query. That behaviour is intentional and should be preserved.

### Correlation

`x-request-id` is bound to the request context for the life of the call, appears
on every log line the AI service emits, is echoed on the response header, and is
returned as `meta.correlationId`. A recruiter action is therefore traceable
frontend → backend → AI service → logs.

---

## 2. Endpoints

All eight are implemented. `meta` is present on **every** successful response.

| Endpoint | Backend method | Implementation | LLM? |
| --- | --- | --- | --- |
| `v1/parse-requirement` | `parseRequirement` | Requirement agent | Yes |
| `v1/parse-resume` | `parseResume` | Resume agent | Yes |
| `v1/match-candidates` | `matchCandidates` | `MatchingCalculator` | **No — deterministic** |
| `v1/boolean-search` | `generateBooleanSearch` | `core/boolean_search.py` | **No — deterministic** |
| `v1/compliance-risk` | `evaluateComplianceRisk` | Rule engine (advisory) | **No — deterministic** |
| `v1/enrich-candidate` | `enrichCandidate` | Skill normaliser | **No — deterministic** |
| `v1/communication-draft` | `generateCommunicationDraft` | Templates + optional polish | Optional |
| `v1/analytics-insight` | `generateAnalyticsInsight` | Funnel arithmetic | **No — deterministic** |

Six of the eight are fully deterministic. Scores, risk figures and search
strings are **computed, not generated** — identical input always yields
identical output, which is what makes a shortlist reproducible and defensible.

### `meta` (required on every response)

```json
{
  "model": "gemini-2.5-flash",   // or "deterministic"
  "version": "1.0.0",
  "generatedAt": "2026-08-15T15:28:20.691Z",
  "correlationId": "..."
}
```

`model: "deterministic"` marks results produced with no LLM involvement, so an
auditor can tell rule output from generated output at a glance.

---

## 3. ⚠️ Required backend change: send context, not just ids

**This is the one change the backend must make.**

Three inputs currently carry only identifiers:

```ts
matchCandidates({ requirementId, candidateIds })
generateBooleanSearch({ requirementId })
evaluateComplianceRisk({ candidateId, requirementId })
```

The AI service **has no database** and must not grow one — the backend is the
system of record (§24). It therefore cannot turn `requirementId` into a
requirement.

Rather than guess, these endpoints return **HTTP 422 `CONTEXT_REQUIRED`**:

```json
{
  "statusCode": 422,
  "code": "CONTEXT_REQUIRED",
  "message": "Cannot fulfil this request without 'requirement'. ...",
  "traceId": "...",
  "details": {
    "missingContext": "requirement",
    "hint": "Send the requirement inline as the optional 'requirement' object."
  }
}
```

### The fix: additive optional context

Every affected request accepts an **optional** inline payload alongside the
identifiers. Nothing existing becomes required, so no current call site breaks.

```ts
// packages/integrations/src/ai/ai-service.contracts.ts
export interface MatchCandidatesInput {
  requirementId: string;
  candidateIds: string[];
  requirement?: RequirementContext;   // ADD
  candidates?: CandidateContext[];    // ADD
}
```

```ts
// services/sourcing/src/sourcing.service.ts
async requestMatch(requirementId: string, candidateIds: string[]) {
  const requirement = await this.requirements.getEntity(requirementId);
  const candidates  = await this.candidates.findByIds(candidateIds);

  return this.ai.matchCandidates({
    requirementId,
    candidateIds,
    requirement: toRequirementContext(requirement),  // full context
    candidates:  candidates.map(toCandidateContext),
  });
}
```

**This follows a precedent the backend already set.** `AISourcingService` does
exactly this for CrewAI dispatch, with the reasoning in a comment:

```ts
// Dispatch the FULL JD context to agents/ (never just "Java Developer").
// RAP_Backend/services/sourcing/src/ai-sourcing/ai-sourcing.service.ts
```

Why inline context beats the alternatives:

- **AI calls back into the backend** — creates a circular dependency, doubles
  latency, and needs a second auth path.
- **AI gets its own database** — two systems of record, guaranteed drift.
- **Inline context** — one round trip, no new dependency, no new auth surface.

### `parse-resume` and `documentRef`

`documentRef` points into the backend's object storage, which the AI service
cannot read. Send the extracted text as `rawText`:

```ts
const text = await this.storage.extractText(documentRef);
await this.ai.parseResume({ documentRef, candidateId, rawText: text });
```

---

## 3b. Recruiter intelligence endpoints

Beyond the original eight, the AI service exposes five additive endpoints. The
backend assembles context for each; the AI service holds no database.

| AI endpoint | Backend route | Purpose |
| --- | --- | --- |
| `v1/copilot/query` | `POST /ai/copilot` | Grounded Q&A over a requirement's candidates |
| `v1/interview/analyze` | `POST /ai/interview/analyze` | Advisory interview summary |
| `v1/communication-draft` | `POST /ai/communication/draft` | Message draft (never sends) |
| `v1/sourcing-jobs` | `POST /sourcing/requirements/:id/start` | Async sourcing run |
| `v1/import-urls` | `POST /requirements/:reqId/candidates/import-urls` | "Add from URL": up to 5 public pages scored synchronously (≤ 50s) |
| `v1/resume-inbox` | `POST /sourcing/resume-inbox` | "Upload resumes": multipart files into the resume inbox |
| `v1/schedule-interview` | *(not wired yet)* | Proposes an interview slot + drafts the invite |

Plus one backend-only analytic, counted from completed sourcing runs:
`GET /analytics/sourcing-effectiveness` (gated on `REPORT_VIEW`, the permission
recruiters actually hold).

**Grounding.** The Copilot receives the requirement's candidates and nothing
else, so an answer can only cite candidates that exist. `referencedCandidateIds`
tells the UI which ones an answer used, so a recruiter can check the claim
against the record rather than trusting the prose.

**Drafts never send.** `POST /ai/communication/draft` returns `sent: false`
explicitly and has no delivery path. Sending is owned by
`packages/notifications` and first outreach requires human approval.

**Scheduling proposes, it does not book.** `v1/schedule-interview` is
deterministic (no LLM) and returns a slot with `status: "PROPOSED"` plus a
ready-to-send invite. The backend owns the action: it creates the calendar event
through its `CALENDAR_PROVIDER` and writes the `Interview` row. Availability
windows are ISO-8601 and all computation is UTC. It has **no backend caller
yet** — the endpoint is live and tested, and wiring a backend route to it is the
remaining step.

### Sourcing write-back

A `SUCCEEDED` **SOURCING** job's callback is where the ranked shortlist stops
being a JSON blob. `CandidateIngestionService` (backend) maps
`output.rankedCandidates[]` onto `Candidate` rows scoped to the requirement, so
the people a run found appear in the recruiter's candidate list and pipeline.

The ranked payload therefore carries contact and profile fields — `phone`,
`linkedin`, `currentCompany`, `currentDesignation`, `workAuthorization` — beyond
what scoring itself needs. Dedup is per-requirement on email / phone / LinkedIn,
so re-running sourcing refreshes people rather than duplicating them; profiles
with no email get a stable synthetic address so that holds for them too.
There is no mock provider; as a backstop the backend still refuses any row
labelled `MOCK` or carrying a reserved example address.

---

## 4. Ownership boundaries

What the AI service must **never** do, because the backend already owns it:

| Capability | Owner |
| --- | --- |
| **Authoritative compliance gate** | `services/compliance/src/domain/compliance-engine.ts` — `evaluateCompliance()` implements business rules 1–12 and blocks submission. The AI's `compliance-risk` is **advisory display only** and must never gate anything. |
| Persistence / system of record | Backend repositories |
| Authentication, RBAC, permissions | `packages/auth` |
| Sending email/SMS | `packages/notifications` — AI produces *drafts*; a human approves; the backend sends |
| Scheduling and reminders | `NotificationService.scheduleReminder` |
| Pipeline / submission state machines | `services/recruiter` |
| Outbound HTTP resilience | `packages/integrations/src/http/http-client.ts` |

### Responsible-AI constraints

- Protected characteristics (age, gender, race, religion, caste, ethnicity,
  disability, marital status, sexual orientation) are **never** inputs to a
  match score, risk score or ranking. The matching calculator reads only skills,
  experience, education and certifications.
- The AI makes no hiring decision. Every output is a recommendation a recruiter
  reviews.
- Unknown data is reported as unknown. An unknown work authorization is flagged
  for confirmation, never assumed in either direction.

---

## 5. Errors

| HTTP | `code` | Meaning |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | Missing/invalid bearer token |
| 422 | `CONTEXT_REQUIRED` | Ids supplied without resolvable context |
| 422 | `VALIDATION_FAILED` | Body failed schema or business validation |
| 502 | `LLM_FAILURE` | Model unreachable or returned unusable output |
| 503 | `LLM_NOT_CONFIGURED` | No `GOOGLE_API_KEY` |
| 503 | `PROVIDER_NOT_CONFIGURED` | Sourcing provider lacks authorised credentials |
| 413 | `PAYLOAD_TOO_LARGE` | `v1/resume-inbox` body over 20 × 10 MB |
| 500 | `AI_SERVICE_ERROR` | Unexpected internal error |

Error bodies mirror the backend's envelope (`statusCode`, `code`, `message`,
`traceId`) and **never** contain a stack trace, prompt, credential or candidate
PII.

The service fails loudly rather than degrading into invention: a missing
credential yields 503, not a plausible fabricated score.

---

## 6. Status

**The backend ↔ AI loop is closed and verified end to end.**

```
POST /api/v1/sourcing/requirements/:id/start
  -> AiJob created, status RUNNING
  -> HttpCrewAiClient POSTs full requirement context to
     POST {AI_SERVICE_BASE_URL}/v1/sourcing-jobs   (202 Accepted)
  -> AI runs sourcing -> compliance -> matching -> ranking
  -> POST /api/v1/ai/jobs/:id/callback
  -> AiJob SUCCEEDED, output = ranked candidates + coverage
  -> recruiter UI polls GET /sourcing/requirements/:id/status
```

Verified with all three services running: job reached `SUCCEEDED` with 6 ranked
candidates and the coverage note *"6 candidate(s) from 2 of 3 provider(s).
Unavailable: LINKEDIN."*

Resolved since the previous revision:

1. ~~No result-ingestion path~~ — `POST /ai/jobs/:id/callback` implemented,
   authenticated with `AI_SERVICE_API_KEY`, idempotent (replay returns 409 and
   changes nothing).
2. ~~`StubCrewAiClient` performs no HTTP call~~ — replaced by
   `HttpCrewAiClient`, which POSTs the full requirement context and supplies the
   callback URL.
3. ~~`AiJobService` discarded the dispatch payload~~ — it sent only
   `{ entityId }`, which the AI service always rejected with
   `CONTEXT_REQUIRED`. It now forwards the caller's complete context.

### Remaining external dependencies

| Item | Owner | Notes |
| --- | --- | --- |
| Job-board credentials | Commercial | Providers report `REQUIRES_CREDENTIALS`; adapters are complete |
| Durable persistence | Database team | `PERSISTENCE_DRIVER=memory`; seam is `CandidatePoolReader` |
| `BACKEND_PUBLIC_URL` | Deployment | Without it the AI service is polled instead of pushing |

### Deliberately not built

**Vector search / embeddings.** The schema has no vector column, and generated
similarity scores are not reproducible — which the "explain why this candidate
ranked #1" requirement depends on. Matching is deterministic (alias +
normaliser). Revisit only with a persisted vector store and an explainability
story.
