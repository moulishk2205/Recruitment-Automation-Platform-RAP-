# 06 · Authentication

Production-grade from day one. There is no mock auth and no development role-switcher anywhere in
this repository.

**Backend team:** this document defines what the frontend expects. Endpoint shapes are in
[08 · API Contracts](08-api-contracts.md); the cookie requirements in §3 are the part most likely
to be missed.

---

## 1. Token strategy

| Token             | Stored in                               | Lifetime      | Readable by JS |
| ----------------- | --------------------------------------- | ------------- | -------------- |
| **Access token**  | Memory only (`lib/auth/token-store.ts`) | short (~15m)  | Yes, in-module |
| **Refresh token** | httpOnly cookie set by the backend      | long (~7–30d) | **No**         |

The access token is held in a module closure — **never** `localStorage` or `sessionStorage`.
Anything readable by injected script is exfiltratable by injected script. The refresh token is
never visible to JavaScript at all.

Consequence: **a page reload starts with no access token.** That is by design. The app silently
mints a new one from the refresh cookie during startup (§4).

---

## 2. Sign-in flow

```
User submits credentials
   → POST /auth/login   (anonymous; credentials: include)
   ← { user, tokens: { accessToken, expiresIn }, mfaRequired }
   ← Set-Cookie: rap_refresh_token=…; HttpOnly; Secure; SameSite=Lax; Path=/

tokenStore.set(accessToken, expiresIn)
setUser(user) → status "authenticated"
redirect → ?next=… or /recruiter/dashboard
```

`LoginResponse` includes `mfaRequired` and `mfaChallengeId` in the contract. The frontend does not
yet implement the challenge step; when the backend enables MFA, that flow is added here.

---

## 3. Cookie requirements — backend

The refresh cookie **must** be set by the backend with:

| Attribute  | Value                       | Why                                               |
| ---------- | --------------------------- | ------------------------------------------------- |
| `HttpOnly` | yes                         | Keeps it out of reach of XSS                      |
| `Secure`   | yes (non-local)             | HTTPS only                                        |
| `SameSite` | `Lax`, or `None` cross-site | `None` **requires** `Secure`                      |
| `Path`     | `/`                         | Sent to `/auth/refresh` and every API call        |
| `Name`     | `rap_refresh_token`         | **Middleware checks this exact name** — see below |

> The cookie name is hard-coded in `src/middleware.ts`. If the backend uses a different name, edge
> redirects break silently: authenticated users get bounced to `/login`. Either use this name or
> tell the frontend team so the constant is updated.

If the API is on a different origin, CORS must allow credentials:

```
Access-Control-Allow-Origin: https://app.rap.internal   # exact origin, not *
Access-Control-Allow-Credentials: true
```

Every request from `apiClient` sends `credentials: "include"`.

---

## 4. Session rehydration on load

Because the access token is memory-only, `AuthProvider` runs this on mount:

```
status = "initialising"
   ├─ dev preview enabled?  → adopt local preview session, stop
   ├─ no API base URL?      → status "unauthenticated", stop
   └─ POST /auth/refresh
        ├─ fails  → status "unauthenticated"
        └─ ok     → GET /auth/me → setUser → status "authenticated"
```

`RouteGuard` renders a spinner during `initialising`, so protected content never flashes before the
session is known.

---

## 5. Token refresh

Implemented in `lib/api/client.ts`.

### Proactive

Before any authenticated request, if the token is within
`NEXT_PUBLIC_TOKEN_REFRESH_LEEWAY_SECONDS` (default 60) of expiry, it is refreshed first — so the
request does not have to fail before being fixed.

### Reactive

A `401` on a non-auth request triggers **one** refresh-and-replay. If the refresh fails, the token
store is cleared, a session-expired handler fires, and the user is sent to `/login`.

### Single-flight guard

```ts
let refreshInFlight: Promise<boolean> | null = null;
```

Concurrent 401s share one refresh promise. Without this, five parallel requests would fire five
refreshes; with a rotating refresh token four would fail and the user would be logged out
mid-session. **If the backend rotates refresh tokens, this is what keeps the app usable.**

The promise is cleared in a microtask so all awaiting callers observe the same result before a new
refresh can begin.

---

## 6. Sign-out

```
POST /auth/logout           (best-effort; backend revokes the refresh token)
tokenStore.clear()
setUser(null) → "unauthenticated"
BroadcastChannel("rap-auth").postMessage({ type: "logout" })
redirect → /login
```

A failed revoke does not trap the user in an authenticated shell — local state is cleared in a
`finally` block regardless. The backend should also clear the refresh cookie in its response.

---

## 7. Session management

| Feature              | Implementation                                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------------- |
| **Idle timeout**     | `mousemove`, `keydown`, `click`, `scroll`, `touchstart` reset a timer; default 30 min → sign-out. |
| **Cross-tab logout** | `BroadcastChannel("rap-auth")`; every tab clears and redirects.                                   |
| **Session expiry**   | `setSessionExpiredHandler` lets `apiClient` notify `AuthProvider` without a circular import.      |

---

## 8. Using auth in components

```tsx
const {
  status, // "initialising" | "authenticated" | "unauthenticated"
  user, // AuthUser | null
  roles, // readonly Role[]
  permissions, // ReadonlySet<Permission>
  displayName,
  login,
  logout,
  hasPermission,
  hasAnyPermission,
  hasRole,
} = useAuth();
```

Prefer the declarative gate for conditional UI:

```tsx
<Can permission={PERMISSIONS.REQUIREMENT_CREATE}>
  <Button>New requirement</Button>
</Can>
```

---

## 9. Error handling

| Status  | Kind           | Frontend behaviour                                   |
| ------- | -------------- | ---------------------------------------------------- |
| 400/422 | `validation`   | Field errors from `issues[]` mapped onto the form    |
| 401     | `unauthorized` | Refresh once; on failure clear session → `/login`    |
| 403     | `forbidden`    | `ForbiddenState` — does not reveal whether it exists |
| 429     | `rate_limited` | Retryable message                                    |
| 5xx     | `server`       | Retryable message; `traceId` shown when supplied     |

For field-level validation the backend should return:

```json
{
  "message": "Validation failed",
  "code": "VALIDATION_ERROR",
  "traceId": "01J…",
  "errors": [{ "field": "email", "message": "Enter a valid email address" }]
}
```

`field` or `property` are both accepted, as are `class-validator` `constraints` objects.

---

## 10. Security notes

- No token is ever placed in a URL, query string, or `localStorage`.
- `next.config.ts` sets `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, and a
  restrictive `Permissions-Policy`.
- The frontend has **no server-side secrets**; every variable is `NEXT_PUBLIC_*`.
- Client-side permission checks are **presentation only**. The backend must authorise every call
  independently.
- Password rules in `resetPasswordSchema` (≥12 chars, upper, lower, digit, symbol) are a UX
  affordance — the backend must enforce its own policy.

---

**Next:** [07 · RBAC & Permissions](07-rbac.md)
