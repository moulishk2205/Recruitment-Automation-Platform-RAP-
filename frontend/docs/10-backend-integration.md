# 10 · Backend Integration

**For the backend team.** How to connect the NestJS API to this frontend without requiring any
frontend change.

Prerequisite reading: [08 · API Contracts](08-api-contracts.md) and [`openapi.yaml`](openapi.yaml).

---

## 1. The contract

The frontend is complete and frozen. Every screen, table, filter, and form exists in its production
shape and validates responses at runtime against the schemas in `lib/api/contracts/`.

**Your side of the contract:** implement the endpoints in
[08 · API Contracts](08-api-contracts.md) with those exact shapes.
**Our side:** no component, route, type, or layout changes when you do.

Connecting is one variable:

```bash
NEXT_PUBLIC_API_BASE_URL=https://api.rap.internal
```

While it is empty, every call short-circuits to `ServiceUnavailableError` and screens render
"Awaiting backend". Nothing is mocked, so nothing has to be removed.

---

## 2. Incremental rollout

You do **not** need to ship all endpoints at once. Per-endpoint behaviour:

| Backend state                       | Frontend shows                         |
| ----------------------------------- | -------------------------------------- |
| No base URL configured              | "Awaiting backend" on every screen     |
| Base URL set, route returns **501** | "Awaiting backend" on that screen only |
| Route returns valid data            | Real UI                                |
| Route returns **5xx**               | Error state with retry                 |
| Route returns malformed data        | Error state + Zod error in console     |

**Returning 501 for unbuilt routes is fully supported and expected.** Ship `/auth/*` first, then a
domain at a time; the app degrades cleanly around whatever is missing.

Suggested order — each step makes the app more usable on its own:

1. `POST /auth/login`, `POST /auth/refresh`, `GET /auth/me`, `POST /auth/logout` → real sign-in
2. `GET /analytics/recruiter/dashboard` → dashboard and reports
3. `GET /requirements`, `GET /candidates` → the two main list screens
4. `GET /pipeline`, `GET /submissions`, `GET /interviews` → remaining screens
5. Detail endpoints, then writes

---

## 3. Non-negotiables

Everything else is negotiable. These four will break the app silently or noisily.

### 3.1 Refresh cookie name and attributes

```
Set-Cookie: rap_refresh_token=<token>; HttpOnly; Secure; SameSite=Lax; Path=/
```

`src/middleware.ts` checks for a cookie named **exactly** `rap_refresh_token` to decide whether to
let a request reach a protected page. A different name means authenticated users are redirected to
`/login` forever, with no error to explain it. Use this name, or tell us and we will change the
constant.

### 3.2 CORS with credentials

If the API is on a different origin:

```
Access-Control-Allow-Origin: https://app.rap.internal   # exact origin — never *
Access-Control-Allow-Credentials: true
Access-Control-Allow-Headers: Content-Type, Authorization
Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS
```

`Allow-Origin: *` is invalid with credentials, and every request we send uses
`credentials: "include"`.

### 3.3 ISO 8601 timestamps

All date fields are validated with Zod `.datetime()`. `2026-07-27T10:30:00.000Z` parses;
`2026-07-27 10:30:00` and epoch integers do not.

### 3.4 `null`, not missing

Nullable fields must be present and `null`. Omitting a key where the schema expects
`T | null` fails validation.

---

## 4. Auth specifics

| Endpoint                     | Notes                                                                         |
| ---------------------------- | ----------------------------------------------------------------------------- |
| `POST /auth/login`           | Returns user + access token; sets refresh cookie. `expiresIn` in **seconds**. |
| `POST /auth/refresh`         | Reads the cookie, no body. **401** when invalid/expired/revoked.              |
| `GET /auth/me`               | Called on every load after refresh.                                           |
| `POST /auth/logout`          | Revoke + clear cookie. **204**.                                               |
| `POST /auth/forgot-password` | **204 always** — never reveal whether an account exists.                      |

**Refresh-token rotation is safe.** The frontend has a single-flight guard: concurrent 401s share
one refresh call, so a rotating token is never consumed twice in parallel. Issue the rotated token
as a `Set-Cookie` on the refresh response.

**Access-token lifetime** — anything from ~5 minutes upward works. The client refreshes proactively
60 seconds before expiry (configurable) and reactively on 401.

---

## 5. Authorisation

The frontend has a full RBAC model ([07 · RBAC](07-rbac.md)) and uses it to hide controls the user
cannot use.

> **Treat none of that as a security boundary.** It is presentation only, and trivially bypassed by
> anyone with devtools. Every privileged operation must be authorised server-side, independently.

Two integration points:

- `roles[]` on `AuthUser` must contain at least one role.
- `permissions[]` is optional. Omit it to use the frontend's role map. If you send it, it
  **replaces** the role defaults entirely — so send the complete effective set, not a delta.

Return **403** for denied operations; the UI shows an access-denied view that does not reveal
whether the resource exists.

---

## 6. Errors

Use the envelope in [08 · API Contracts](08-api-contracts.md#error-envelope). Two requests:

- **Always send `traceId`.** It is displayed in the error UI so a user can quote it in a support
  ticket and you can find the request in your logs.
- **Send field errors as `errors[]`** for 400/422. They are bound directly to form fields. Without
  them the user only sees a generic form-level message.

NestJS `ValidationPipe`'s default `message: string[]` is handled, as are `class-validator`
`constraints` objects — but an explicit `errors[]` gives the best UX.

---

## 7. Open questions for the backend team

Decisions we could not make unilaterally. Each has a safe default today.

### 7.1 Pagination

List endpoints currently parse a **bare array**; pagination controls render but are disabled. The
intended envelope already exists in code:

```jsonc
{ "items": [...], "total": 128, "page": 1, "pageSize": 25 }
```

Switching is a one-line change per service, but it is **not backward compatible**. Tell us before
you switch so we land both sides together.

### 7.2 Two stage vocabularies

- Analytics funnel: `SOURCED · SCREENED · SUBMITTED · INTERVIEWED · OFFERED · PLACED`
- Pipeline board: `SOURCED · SCREENING · SUBMITTED · INTERVIEW · OFFER · PLACED`

These were modelled separately (a funnel measures completed transitions; a board shows current
state). If they should be one enum, say so and we will unify. **Do not send one where the other is
expected** — the values differ and validation will fail.

### 7.3 Overloaded `status` on interviews

`GET /interviews?status=upcoming|today|past` is a _time scope_, but the response `status` field is
_interview state_ (`SCHEDULED`, `CONFIRMED`, …). Cleaner as `?scope=` plus `?status=`. Happy to
change the client — confirm the parameter names.

### 7.4 Filter semantics

`search` is expected to match across the obvious human fields (name, title, reference, client,
email). Confirm whether matching is prefix, substring, or full-text so filter UX matches reality.

### 7.5 MFA

`LoginResponse` carries `mfaRequired` and `mfaChallengeId`, but no challenge screen exists yet. Tell
us when MFA is coming and we will build the step.

---

## 8. Verifying the connection

```bash
# .env.local
NEXT_PUBLIC_API_BASE_URL=http://localhost:4000
```

```bash
npm run dev
```

Checklist:

1. `/login` — sign in with real credentials. Network tab should show `POST /auth/login` returning
   200 with a `Set-Cookie`.
2. Reload the page — you should stay signed in. This proves the refresh cookie and
   `POST /auth/refresh` work. **If you are bounced to `/login`, the cookie name or CORS is wrong.**
3. Open each portal screen. Panels with a live endpoint show data; others still show "Awaiting
   backend".
4. Watch the console — a Zod error names the exact field that does not match the contract.
5. Let the access token expire and make a request; it should refresh transparently.
6. Sign out in one tab; other tabs should follow within a second.

---

## 9. Contact points in the code

| Question                        | File                      |
| ------------------------------- | ------------------------- |
| Exact response shape            | `lib/api/contracts/`      |
| Endpoint paths and query params | `lib/api/services/`       |
| How requests are built          | `lib/api/client.ts`       |
| Cookie name checked at the edge | `src/middleware.ts`       |
| Error mapping                   | `lib/api/errors.ts`       |
| Roles and permissions           | `lib/rbac/permissions.ts` |

---

**Back to:** [README](../README.md)
