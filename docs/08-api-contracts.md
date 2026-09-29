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
    "source": "LINKEDIN",
    "updatedAt": "2026-07-26T14:00:00.000Z",
  },
]
```

| Field               | Enum                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------ |
| `status`            | `NEW` · `IN_PROGRESS` · `SHORTLISTED` · `REJECTED`                                   |
| `workAuthorization` | `CITIZEN` · `PERMANENT_RESIDENT` · `H1B` · `H4_EAD` · `OPT` · `CPT` · `TN` · `OTHER` |
| `source`            | `LINKEDIN` · `DICE` · `MONSTER` · `INTERNAL` · `REFERRAL` · `DIRECT`                 |

**`matchScore` must be 0–100** (or `null` when not yet scored) — values outside the range fail
validation. The UI bands it: ≥90 Excellent, 75–89 Strong, 60–74 Moderate, <60 Low.

### `GET /candidates/{id}`

A single `Candidate`.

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
