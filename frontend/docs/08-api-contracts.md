# 08 · API Contracts

**Primary reference for the backend team.**

Every endpoint the frontend calls, with exact request and response shapes. These are not
aspirational — they are the schemas the frontend **already validates against at runtime**. A
response that does not match fails loudly at the boundary with a Zod error.

Machine-readable equivalent: [`openapi.yaml`](openapi.yaml).

Source of truth in code: [`lib/api/contracts/`](../lib/api/contracts) and
[`lib/api/services/`](../lib/api/services).

---

## Conventions

| Aspect         | Contract                                                                     |
| -------------- | ---------------------------------------------------------------------------- |
| Base URL       | `NEXT_PUBLIC_API_BASE_URL`, e.g. `https://api.rap.internal`                  |
| Content type   | `application/json`                                                           |
| Auth           | `Authorization: Bearer <accessToken>` on all but `/auth/*` anonymous routes  |
| Cookies        | Every request sends `credentials: "include"`                                 |
| Timestamps     | **ISO 8601 UTC** — `2026-07-27T10:30:00.000Z`. Validated with `.datetime()`. |
| Absent values  | Use `null`, not omission, for nullable fields                                |
| IDs            | Opaque strings. Format is yours (UUID/CUID); the frontend never parses them  |
| Money          | Numbers plus an ISO-4217 `currency` string                                   |
| Unknown fields | Ignored by Zod — additive changes are safe                                   |

> **Two things that will break the frontend:** a non-ISO timestamp, and `undefined`/missing where
> the schema says nullable. Both throw at parse time.

### Error envelope

Non-2xx responses should use this shape. Every field is optional except a message.

```json
{
  "message": "Human-readable summary",
  "code": "REQUIREMENT_ALREADY_CLOSED",
  "statusCode": 409,
  "traceId": "01JABCXYZ…",
  "errors": [{ "field": "email", "message": "Enter a valid email address" }]
}
```

`message` may be a string or a string array (NestJS `ValidationPipe` default — both handled).
`errors[]` accepts `field` or `property`, and `class-validator` `constraints` objects.
`traceId` is surfaced in the UI for support correlation — please send it.

### Status code mapping

| Status  | Frontend kind         | Behaviour                                                        |
| ------- | --------------------- | ---------------------------------------------------------------- |
| 400/422 | `validation`          | Field errors bound to the form                                   |
| 401     | `unauthorized`        | Refresh once, then sign out                                      |
| 403     | `forbidden`           | Access-denied view                                               |
| 404     | `not_found`           | Not-found state                                                  |
| 409     | `conflict`            | Message shown, no retry                                          |
| 429     | `rate_limited`        | Retryable                                                        |
| 500+    | `server`              | Retryable, `traceId` shown                                       |
| 501     | `not_implemented`     | **"Awaiting backend" state** — safe to return for unbuilt routes |
| 503     | `service_unavailable` | Same pending treatment                                           |

> Returning **501** from a route you have not built yet is fully supported — the frontend shows the
> same "Awaiting backend" panel it shows today, with no errors in the console.

---

## Authentication

### `POST /auth/login` — anonymous

```jsonc
// Request
{ "email": "recruiter@acme.com", "password": "…", "rememberMe": false }
```

```jsonc
// 200
{
  "user": {/* AuthUser — see below */},
  "tokens": { "accessToken": "eyJ…", "expiresIn": 900, "tokenType": "Bearer" },
  "mfaRequired": false,
  "mfaChallengeId": null,
}
```

**Must also set** `Set-Cookie: rap_refresh_token=…; HttpOnly; Secure; SameSite=Lax; Path=/`.
See [06 · Authentication §3](06-authentication.md#3-cookie-requirements--backend) — the cookie
**name matters**, it is checked by edge middleware.

`expiresIn` is **seconds**.

### `POST /auth/refresh` — cookie only

No body. Reads the refresh cookie.

```jsonc
// 200
{ "accessToken": "eyJ…", "expiresIn": 900 }
```

Return **401** when the cookie is missing, expired, or revoked. If you rotate refresh tokens, issue
the new one as a `Set-Cookie` on this response — the frontend's single-flight guard makes rotation
safe.

### `GET /auth/me`

Returns `AuthUser`. Called on every app load after a successful refresh.

### `POST /auth/logout`

Revoke the refresh token and clear the cookie. Return **204**.

### `POST /auth/forgot-password` — anonymous

```jsonc
{ "email": "recruiter@acme.com" }
```

Return **204 regardless of whether the address exists** — do not leak account existence.

### `POST /auth/reset-password` — anonymous

```jsonc
{ "token": "…", "password": "…" }
```

The frontend enforces ≥12 chars with upper, lower, digit, and symbol as a UX affordance. Enforce
your own policy server-side.

### `AuthUser`

```ts
{
  id: string;
  email: string;                 // valid email
  firstName: string;
  lastName: string;
  avatarUrl: string | null;      // valid URL when present
  roles: Role[];                 // ≥1. RECRUITER|EMPLOYER|CANDIDATE|SUPPORT|ADMIN|SUPER_ADMIN
  permissions?: string[];        // optional per-user override — see RBAC doc
  organizationId: string | null;
  jobTitle: string | null;
  mfaEnabled: boolean;           // defaults false
}
```

> `roles` must contain **at least one** entry — an empty array fails validation.
> Omit `permissions` to use the role map; sending a partial list **replaces** role defaults.

---

## Analytics

### `GET /analytics/recruiter/dashboard`

Query: `from`, `to` (optional). Powers both the Dashboard and Reports screens.

```jsonc
{
  "metrics": [
    {
      "key": "open_requirements",
      "label": "Open requirements",
      "value": 24,
      "changePercent": 12.5,
      "format": "number",
    },
  ],
  "funnel": [{ "stage": "SOURCED", "count": 340 }],
  "pipeline": [{ "status": "NEW", "count": 58 }],
  "recentActivity": [
    {
      "id": "act_1",
      "type": "MATCH_COMPLETED",
      "message": "AI matched 12 candidates to Senior React Developer",
      "occurredAt": "2026-07-27T10:30:00.000Z",
      "actor": null,
      "agent": "matching-agent",
    },
  ],
}
```

| Field                   | Enum values                                                                                                                  |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `metrics[].format`      | `number` · `percent` · `duration_days` · `currency`                                                                          |
| `funnel[].stage`        | `SOURCED` · `SCREENED` · `SUBMITTED` · `INTERVIEWED` · `OFFERED` · `PLACED`                                                  |
| `pipeline[].status`     | `NEW` · `IN_PROGRESS` · `SHORTLISTED` · `REJECTED`                                                                           |
| `recentActivity[].type` | `REQUIREMENT_CREATED` · `CANDIDATE_SOURCED` · `RESUME_PARSED` · `MATCH_COMPLETED` · `INTERVIEW_SCHEDULED` · `OFFER_RELEASED` |

`actor` is a person, `agent` is an AI agent — exactly one is normally non-null. This distinction
drives the "AI performs, humans decide" framing in the activity feed.

---

## Requirements

### `GET /requirements`

Query: `search`, `status`, `page`. **Currently expects a bare array.**

```jsonc
[
  {
    "id": "req_01",
    "reference": "RAP-1042",
    "title": "Senior React Developer",
    "clientName": "Acme Corp",
    "location": "Bengaluru, India",
    "remote": true,
    "employmentType": "FULL_TIME",
    "status": "SOURCING",
    "priority": "HIGH",
    "openings": 3,
    "submittedCount": 7,
    "minExperienceYears": 5,
    "skills": ["React", "TypeScript", "Node.js"],
    "rateMin": 90,
    "rateMax": 120,
    "currency": "USD",
    "createdAt": "2026-07-01T09:00:00.000Z",
    "targetCloseDate": "2026-08-15T00:00:00.000Z",
    "ownerName": "Priya Nair",
  },
]
```

| Field            | Enum                                                                             |
| ---------------- | -------------------------------------------------------------------------------- |
| `employmentType` | `W2` · `C2C` · `TEMP_1099` · `FULL_TIME` · `CONTRACT`                            |
| `status`         | `DRAFT` · `OPEN` · `SOURCING` · `INTERVIEWING` · `ON_HOLD` · `CLOSED` · `FILLED` |
| `priority`       | `LOW` · `MEDIUM` · `HIGH` · `CRITICAL`                                           |

### `GET /requirements/{id}`

A single `Requirement`.

---

## Candidates

### `GET /candidates`

Query: `search`, `status`, `page`. Bare array.

```jsonc
[
  {
    "id": "cand_01",
    "firstName": "Arjun",
    "lastName": "Kumar",
    "email": "arjun@example.com",
    "phone": "+91…",
    "headline": "Senior Full Stack Developer",
    "location": "Bengaluru, India",
    "avatarUrl": null,
    "status": "SHORTLISTED",
    "matchScore": 98,
    "experienceYears": 8,
    "skills": ["React", "Node.js", "AWS"],
    "workAuthorization": "CITIZEN",
    "noticePeriodDays": 30,
    "source": "HACKER_NEWS",
    "sourceUrl": "https://news.ycombinator.com/item?id=<commentId>",
    "sourcedAt": "2026-10-14T09:12:00.000Z",
    "provenance": [
      {
        "source": "HACKER_NEWS",
        "sourceCandidateId": "<commentId>",
        "sourceUrl": "https://news.ycombinator.com/item?id=<commentId>",
        "retrievedAt": "2026-10-14T09:12:00.000Z",
        "method": "PUBLIC_PAGE",
        "evidence": "Ask HN: Who wants to be hired? (October 2026), comment by <hnUser>",
      },
      {
        "source": "GITHUB",
        "sourceCandidateId": "<login>",
        "sourceUrl": "https://github.com/<login>",
        "retrievedAt": "2026-10-14T09:12:04.000Z",
        "method": "OFFICIAL_API",
        "evidence": "GitHub profile @<login> via REST user search (location:Austin language:Python)",
      },
    ],
    "updatedAt": "2026-07-26T14:00:00.000Z",
  },
]
```

| Field                 | Enum                                                                                                                                |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `status`              | `NEW` · `IN_PROGRESS` · `SHORTLISTED` · `REJECTED`                                                                                  |
| `workAuthorization`   | `CITIZEN` · `PERMANENT_RESIDENT` · `H1B` · `H4_EAD` · `OPT` · `CPT` · `TN` · `OTHER`                                                |
| `source`              | `LINKEDIN` · `DICE` · `MONSTER` · `INTERNAL` · `REFERRAL` · `DIRECT` · `HACKER_NEWS` · `GITHUB` · `EMAIL_INBOX` · `WEB` (or `null`) |
| `provenance[].method` | `PUBLIC_PAGE` · `OFFICIAL_API` · `EMAIL_ATTACHMENT` · `MANUAL_UPLOAD` · `INTERNAL_DB`                                               |

**Provenance fields** — where RAP found the candidate:

| Field        | Type                 | Notes                                                                                                                                         |
| ------------ | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `source`     | string \| `null`     | Primary source (the first provenance entry).                                                                                                  |
| `sourceUrl`  | string \| `null`     | Exact page the candidate was found on (HN comment, GitHub profile). `null` for files.                                                         |
| `sourcedAt`  | ISO 8601 \| `null`   | When RAP retrieved it.                                                                                                                        |
| `provenance` | array (default `[]`) | One entry per contributing source after cross-source dedupe: `source`, `sourceCandidateId`, `sourceUrl`, `retrievedAt`, `method`, `evidence`. |

The frontend parses `source` and `provenance[].method` **tolerantly**: a value outside the lists above
still parses (it is shown with a humanised label), so a source added on the backend first cannot fail
the whole candidate list. `sourceUrl` values that are not `http(s)` URLs are dropped (treated as
`null`) rather than rendered as links. All three provenance fields are optional on the wire for
backward compatibility; the parsed `Candidate` always carries them (`null` / `[]`).

Résumés a recruiter downloads from Monster or Dice by hand and drops into the inbox keep `MONSTER` /
`DICE` as their source. RAP never visits those sites itself.

**`matchScore` must be 0–100** (or `null` when not yet scored) — values outside the range fail
validation. The UI bands it: ≥90 Excellent, 75–89 Strong, 60–74 Moderate, <60 Low.

### `GET /candidates/{id}`

A single `Candidate`.

### `POST /requirements/{reqId}/candidates/import-urls` — "Add from URL"

Permission `candidate:create`. `reqId` is the public `RQ-…` reference or the internal id. The
backend passes the requirement context to the agents service, which reads each page once (robots.txt
honoured, honest User-Agent, no sign-in), and stores whoever it finds exactly like a sourcing run.
Synchronous, so the client allows **70 s** instead of the default 30 s.

```jsonc
// request
{ "urls": ["https://janedoe.dev", "https://example.com/jane-doe-resume.pdf"] } // 1–5, http(s)

// 200
{
  "imported": 1, // created + updated
  "created": 1,
  "updated": 0,
  "skipped": [{ "url": "https://www.linkedin.com/in/…", "code": "BLOCKED_DOMAIN", "reason": "…" }],
}
```

Skip `code`: `BLOCKED_DOMAIN` · `ROBOTS_DISALLOWED` · `FETCH_FAILED` · `UNSUPPORTED_TYPE` ·
`NOT_A_CANDIDATE` · `PARSE_FAILED` (parsed tolerantly; an unknown code shows the service's `reason`).
Never fetched, with their subdomains: linkedin.com, monster.com, dice.com, indeed.com, glassdoor.com,
ziprecruiter.com, careerbuilder.com — the UI tells the recruiter to download the résumé in their own
browser and use "Upload resumes". Imported candidates carry `source: "WEB"`, `method: "PUBLIC_PAGE"`
and the page as `sourceUrl`.

### `POST /sourcing/resume-inbox` — "Upload resumes"

Permission `candidate:create`. `multipart/form-data`: `source` (`monster` · `dice` · `email` ·
`other`) and 1–20 `files` parts (`.pdf` `.docx` `.txt` `.md` `.html`, 10 MB each; checked client-side
too). The backend forwards to the agents service, which writes the files into the résumé inbox; the
next sourcing run parses them. Client timeout 120 s.

```jsonc
{
  "saved": [{ "fileName": "jane-doe.pdf", "sha256": "…" }],
  "duplicates": [{ "fileName": "john-roe.docx", "sha256": "…" }], // already in the inbox
  "rejected": [{ "fileName": "notes.exe", "reason": "…" }],
}
```

"X-ray search" in the requirement workspace has no endpoint: it builds Google / GitHub search links
(`lib/utils/xray-search.ts`) that open in the recruiter's own browser.

---

## Pipeline

### `GET /pipeline`

Query: `requirementId`. Bare array. The board groups client-side by `stage`.

```jsonc
[
  {
    "id": "pipe_01",
    "candidateId": "cand_01",
    "candidateName": "Arjun Kumar",
    "requirementTitle": "Senior React Developer",
    "stage": "INTERVIEW",
    "matchScore": 98,
    "updatedAt": "2026-07-26T14:00:00.000Z",
  },
]
```

`stage`: `SOURCED` · `SCREENING` · `SUBMITTED` · `INTERVIEW` · `OFFER` · `PLACED`

> These six differ from the analytics `funnel` stages (`SCREENED`, `INTERVIEWED`). If they should be
> one vocabulary, tell the frontend team and we will unify — do not silently send one for the other.

---

## Submissions

### `GET /submissions`

Query: `search`, `status`. Bare array.

```jsonc
[
  {
    "id": "sub_01",
    "candidateName": "Arjun Kumar",
    "requirementTitle": "Senior React Developer",
    "clientName": "Acme Corp",
    "status": "CLIENT_REVIEW",
    "submittedRate": 105,
    "currency": "USD",
    "submittedAt": "2026-07-20T11:00:00.000Z",
    "submittedBy": "Priya Nair",
  },
]
```

`status`: `SUBMITTED` · `CLIENT_REVIEW` · `INTERVIEW` · `REJECTED` · `OFFERED` · `PLACED`

---

## Interviews

### `GET /interviews`

Query: `search`, `status`. `status` currently carries the UI scope — `upcoming` · `today` · `past`.

```jsonc
[
  {
    "id": "int_01",
    "candidateName": "Arjun Kumar",
    "requirementTitle": "Senior React Developer",
    "clientName": "Acme Corp",
    "round": 2,
    "mode": "VIDEO",
    "status": "CONFIRMED",
    "scheduledAt": "2026-07-29T09:30:00.000Z",
    "durationMinutes": 60,
    "interviewers": ["Jane Doe"],
    "meetingUrl": "https://meet.example.com/abc",
  },
]
```

| Field    | Enum                                                              |
| -------- | ----------------------------------------------------------------- |
| `mode`   | `PHONE` · `VIDEO` · `ONSITE`                                      |
| `status` | `SCHEDULED` · `CONFIRMED` · `COMPLETED` · `CANCELLED` · `NO_SHOW` |

> `status` is overloaded: the query parameter is a time scope, the response field is interview
> state. Worth splitting into `scope` and `status` — flag it and we will update the service.

---

## Pagination

`paginatedSchema()` exists in `lib/api/contracts/recruitment.ts` and is the intended envelope:

```jsonc
{ "items": [/* … */], "total": 128, "page": 1, "pageSize": 25 }
```

**List endpoints currently parse a bare array**, and pagination controls are rendered but disabled.
When you are ready to paginate, tell the frontend team: we switch the service to the envelope and
enable the controls. It is a one-line change per service — but it is **not** backward compatible, so
it must be coordinated, not shipped silently.

---

## Endpoints referenced but not yet wired

Surfaced in Settings as pending. No frontend client exists yet.

| Endpoint                         | Purpose               |
| -------------------------------- | --------------------- |
| `PATCH /auth/me`                 | Update own profile    |
| `POST /auth/change-password`     | Rotate password       |
| `GET /auth/sessions`             | List active sessions  |
| `GET /notifications/preferences` | Notification settings |

---

**Next:** [09 · State & Data Fetching](09-state-and-data.md) ·
[10 · Backend Integration](10-backend-integration.md)
