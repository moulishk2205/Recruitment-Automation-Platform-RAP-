# RAP Backend & Database Team Handoff

Everything the backend and database teams need to connect to the AI service.
Nothing here requires the database to exist first.

## Ownership

| Concern | Owner | Notes |
| --- | --- | --- |
| Persistence, migrations, pgvector | **Database team** | AI service has no database and must never grow one |
| Business API, auth, RBAC, workflow | **Backend** | System of record |
| Authoritative compliance gate | **Backend** | `evaluateCompliance()` — blocks submission |
| Sending email/SMS | **Backend** | `packages/notifications`; AI only drafts |
| AI reasoning, sourcing, scoring, agents | **AI service** | This repo |
| Candidate retrieval from portals | **Providers** | Authorised APIs only |

---

## Part 1 — Backend changes required

### 1.1 Send context alongside identifiers (blocking)

Three existing endpoints receive only IDs, which the AI service cannot resolve.
They currently return `422 CONTEXT_REQUIRED`. Add **optional** fields — no
existing call site breaks.

```ts
// packages/integrations/src/ai/ai-service.contracts.ts
export interface MatchCandidatesInput {
  requirementId: string;
  candidateIds: string[];
  requirement?: RequirementContext;   // ADD
  candidates?: CandidateContext[];    // ADD
}

export interface GenerateBooleanSearchInput {
  requirementId: string;
  requirement?: RequirementContext;   // ADD
}

export interface EvaluateComplianceRiskInput {
  candidateId: string;
  requirementId: string;
  requirement?: RequirementContext;   // ADD
  candidate?: CandidateContext;       // ADD
}

export interface ParseResumeInput {
  documentRef: string;
  candidateId?: string;
  rawText?: string;                   // ADD — extract text before calling
}
```

`RequirementContext` mirrors your own `Requirement` entity (camelCase, all
fields optional). `CandidateContext` mirrors your candidate DTO plus an optional
`resumeText`.

This follows the precedent your own code already set:

```ts
// Dispatch the FULL JD context to agents/ (never just "Java Developer").
// services/sourcing/src/ai-sourcing/ai-sourcing.service.ts
```

### 1.2 Add a job result callback (blocking for async sourcing)

**There is currently no inbound result path anywhere in the backend.** `AiJob`
and `AISourcingJob` are created `QUEUED` and nothing ever writes `SUCCEEDED`,
`output`, `candidateIds` or `completedAt`. Async sourcing cannot complete until
this exists.

Add one authenticated endpoint:

```
POST /api/v1/ai/jobs/:id/callback
```

Request body (sent by the AI service):

```jsonc
{
  "jobId": "uuid",
  "status": "SUCCEEDED",          // QUEUED|RUNNING|SUCCEEDED|FAILED|CANCELLED
  "agent": "SOURCING",
  "entityType": "Requirement",
  "entityId": "req-123",
  "output": { /* see §1.3 */ },
  "error": null,
  "startedAt": "2026-08-15T10:00:00.000Z",
  "finishedAt": "2026-08-15T10:00:42.000Z",
  "latencyMs": 42000,
  "attempts": 1,
  "correlationId": "…",
  "idempotencyKey": "sha256-prefix"
}
```

Headers: `authorization: Bearer <shared key>`, `idempotency-key: <key>`,
`x-request-id: <correlationId>`.

These map 1:1 onto fields your `AiJob` entity **already declares** — no schema
change needed.

**Idempotency contract.** Callbacks are retried. Store `idempotencyKey`; on a
repeat, return **409** and change nothing. The AI client treats 409 as success.
Retry policy: 5xx/timeout/network are retried with backoff; 4xx is not.

### 1.3 Sourcing job `output` shape

```jsonc
{
  "requirementId": "req-123",
  "candidateCount": 12,
  "rankedCandidates": [
    {
      "rank": 1, "fullName": "…", "email": "…", "location": "…",
      "totalExperience": 5, "skills": ["java"],
      "finalScore": 84.4, "matchScore": 85.0, "complianceScore": 83.6,
      "recommendation": "Interview",
      "matchedSkills": ["java"], "missingSkills": [],
      "compliancePassed": true
    }
  ],
  "coverage": {
    "note": "12 candidate(s) from 2 of 3 provider(s). Unavailable: LINKEDIN.",
    "providersSucceeded": ["INTERNAL", "GITHUB"],
    "providersFailed": ["LINKEDIN"],
    "isPartial": true
  },
  "ingestion": { "received": 18, "rejected": 2, "canonical": 12, "merged": 4 },
  "stagesCompleted": ["sourcing", "compliance", "matching", "ranking"],
  "errors": [],
  "durationSeconds": 4.2
}
```

> **Surface `coverage` in the UI.** "12 candidates" without it implies complete
> coverage of a search that only partly ran.

### 1.4 New endpoints available

| Endpoint | Purpose |
| --- | --- |
| `POST /v1/sourcing-jobs` | Start async sourcing → `202` + `jobId` |
| `GET /v1/sourcing-jobs/{id}` | Poll status (fallback if callback fails) |
| `POST /v1/copilot/query` | Grounded recruiter Q&A |
| `POST /v1/interview/analyze` | Interview feedback analysis |

The original eight endpoints are unchanged.

### 1.5 Replace `StubCrewAiClient`

It returns `{accepted: true}` without making any HTTP call, so a dispatch looks
successful while nothing was dispatched. Point it at
`POST {AI_SERVICE_BASE_URL}/v1/sourcing-jobs`, or drop it in favour of calling
that endpoint directly.

---

## Part 2 — Database team requirements

**The AI service needs nothing from you to work today.** It runs on in-memory
adapters and inline context. This section is what would make it *better*.

### 2.1 The single seam

The only place AI touches persistence is one callable:

```python
# providers/internal_provider.py
CandidatePoolReader = Callable[[SearchStrategy], Sequence[SourcedCandidate]]
```

Implement that against Postgres and pass it in:

```python
InternalCandidateSource(reader=my_postgres_reader)
```

Nothing else in the AI layer changes — not the orchestrator, ingestion, matching
or ranking. Everything else already works through it.

### 2.2 Query shape the reader must support

`SearchStrategy` (see `core/search_strategy.py`) carries:

| Field | Suggested index |
| --- | --- |
| `mandatory_skills`, `preferred_skills` | GIN on a normalised `skills` array |
| `min/max_experience_years` | btree on `total_experience` |
| `locations` | btree on `location` |
| `work_authorizations`, `tax_terms` | btree; enum-typed |
| `job_titles` | trigram or full-text |

Retrieval should be **permissive** — return anything plausibly relevant. Scoring
is the AI layer's job and is deterministic and explainable; filtering hard in SQL
silently drops people before they are ever scored.

### 2.3 Fields the canonical candidate needs

`SourcedCandidate` (`providers/base.py`) — provenance fields are **mandatory**:

```
source, source_candidate_id, profile_url, retrieved_at, source_metadata
full_name, email, phone, location, headline
current_company, current_designation, total_experience
skills[], education[], certifications[]
work_authorization, tax_term, notice_period      # US IT staffing
resume_text
```

Provenance is never dropped through normalisation, dedup or merge. A recruiter
must be able to see which platform surfaced a person, and a data-subject request
must be traceable to a source.

### 2.4 Deduplication expectations

Dedup runs in the AI layer (`core/dedup.py`) and merges on strong identifiers
only: email, phone (last 10 digits), normalised profile URL, `source:id`.

If you store candidates, index **normalised** forms of email, phone and profile
URL — otherwise cross-source merging degrades badly at scale.

Name/company/location is deliberately **not** a merge signal; it only flags pairs
for human review. Merging two different people attaches one person's contact
details to another's history, silently.

### 2.5 What is NOT needed

- **pgvector / embeddings** — not used. Matching is deterministic
  (alias + normaliser). Introducing embeddings would make scores
  non-reproducible, which the compliance story depends on.
- **An AI-owned schema** — there is none, deliberately.
- **AI job persistence** — your `AiJob` is the durable record. The AI service's
  job store is in-process only and intentionally disposable.

### 2.6 State transitions to persist

```
AiJob:          QUEUED -> RUNNING -> SUCCEEDED | FAILED | CANCELLED
AISourcingJob:  QUEUED -> RUNNING -> COMPLETED | FAILED
```

The AI service drives these via the callback; you persist them.

---

## Part 3 — Provider credentials

Set only what you hold contracts for. Absent credentials leave a provider
honestly unqueried — never silently empty.

```bash
SOURCING_ENABLED_PROVIDERS=internal,hacker_news,github,resume_inbox   # add: linkedin,dice,monster,indeed,naukri

LINKEDIN_ACCESS_TOKEN=     # LinkedIn Talent Solutions partner access
DICE_API_KEY=              # Dice employer/API subscription
MONSTER_API_KEY=           # Monster employer API agreement
INDEED_ACCESS_TOKEN=       # Indeed partner access (heavily restricted)
NAUKRI_API_KEY=            # Naukri RMS/Resdex subscription
```

**Authorised APIs only.** The AI service performs no scraping, no browser
automation, no CAPTCHA solving and no rate-limit evasion — those breach the
platforms' terms of service, and your own backend holds the same rule
("Never contains scraping/browser-automation").

Endpoint paths and response shapes follow published partner documentation and
should be confirmed against the contract you actually sign; partner tiers differ
in available fields.
