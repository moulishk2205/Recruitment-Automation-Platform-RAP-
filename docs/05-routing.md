# 05 · Routing

Next.js 15 App Router. Every path is declared once in
[`lib/config/routes.ts`](../lib/config/routes.ts) so links, guards, middleware, and navigation
cannot drift.

---

## Route table

### Public — `(auth)` group

| Path               | Page               | Purpose                         |
| ------------------ | ------------------ | ------------------------------- |
| `/login`           | `LoginForm`        | Sign in                         |
| `/forgot-password` | _(route reserved)_ | Request a reset link            |
| `/reset-password`  | _(route reserved)_ | Set a new password from a token |

### Protected — `(portal)` group

| Path                      | Page               | Primary permission |
| ------------------------- | ------------------ | ------------------ |
| `/recruiter/dashboard`    | `DashboardView`    | `requirement:view` |
| `/recruiter/requirements` | `RequirementsView` | `requirement:view` |
| `/recruiter/candidates`   | `CandidatesView`   | `candidate:view`   |
| `/recruiter/pipeline`     | `PipelineView`     | `pipeline:view`    |
| `/recruiter/submissions`  | `SubmissionsView`  | `submission:view`  |
| `/recruiter/interviews`   | `InterviewsView`   | `interview:view`   |
| `/recruiter/reports`      | `ReportsView`      | `report:view`      |
| `/recruiter/settings`     | `SettingsView`     | — (always visible) |

### System

| Path | Behaviour             |
| ---- | --------------------- |
| `/`  | Redirects to `/login` |

### Declared but not yet implemented

`lib/config/routes.ts` also declares these. They are referenced by helpers but have no `page.tsx`
yet, so they currently 404:

- `/recruiter/requirements/new`
- `/recruiter/requirements/[id]`
- `/recruiter/candidates/[id]`
- `/403`, `/404`

---

## Route groups

```
src/app/
├── (auth)/     → public.  Split brand panel + form layout.
└── (portal)/   → protected.  RouteGuard + PortalShell.
```

Parenthesised segments **do not appear in the URL**. They exist so the public and authenticated
layouts differ without repeating guard logic on every page.

`(portal)/layout.tsx` is where protection is applied — once, for every descendant:

```tsx
export default function PortalLayout({ children }) {
  return (
    <RouteGuard>
      <PortalShell>{children}</PortalShell>
    </RouteGuard>
  );
}
```

---

## Two layers of protection

### 1. Edge middleware — `src/middleware.ts`

Runs before a protected page is served. It performs the **cheap** check only: does a refresh-token
cookie (`rap_refresh_token`) exist?

| Condition                     | Result                                   |
| ----------------------------- | ---------------------------------------- |
| Public route + session cookie | Redirect → `/recruiter/dashboard`        |
| Protected route + no cookie   | Redirect → `/login?next=<original-path>` |
| Otherwise                     | Continue                                 |

It deliberately **does not verify the token**. The signing key belongs to the backend;
re-implementing verification at the edge would duplicate authority and drift out of sync. Real
enforcement is the backend rejecting unauthorised calls.

Matcher excludes `_next/static`, `_next/image`, `favicon.ico`, and any path with a file extension.

> In development preview mode, middleware returns `next()` for every route, so the sign-in page
> itself stays reachable for work on it.

### 2. Client guard — `RouteGuard`

Handles the session **lifecycle** — the case where a session ends while the user is already on a
page.

| Auth status       | Renders                                           |
| ----------------- | ------------------------------------------------- |
| `initialising`    | Centred spinner                                   |
| `unauthenticated` | `null`, and redirects to `/login`                 |
| `authenticated`   | Children, or `ForbiddenState` if under-privileged |

Per-route restrictions:

```tsx
<RouteGuard requiredPermissions={[PERMISSIONS.REPORT_VIEW]}>…</RouteGuard>
<RouteGuard allowedRoles={[ROLES.ADMIN, ROLES.SUPER_ADMIN]}>…</RouteGuard>
```

`requiredPermissions` is satisfied when the user holds **any one** of them.

---

## The `next` parameter

When middleware bounces an unauthenticated user, it preserves the destination:

```
/recruiter/candidates  →  /login?next=%2Frecruiter%2Fcandidates
```

`LoginForm` reads it after a successful sign-in and redirects there, falling back to the dashboard.
It only accepts values beginning with `/`, so the parameter cannot be used for an open redirect to
an external host.

---

## Page convention

Route files stay thin. They are server components that own metadata and render a view:

```tsx
import type { Metadata } from "next";
import { CandidatesView } from "@/apps/recruiter/components/candidates-view";

export const metadata: Metadata = { title: "Candidates" };

export default function CandidatesPage() {
  return <CandidatesView />;
}
```

This keeps the interactive view a client component without making the whole route client-rendered,
and keeps `metadata` (a server-only export) working.

Titles compose through the root template: `Candidates` → **“Candidates · RAP”**.

---

## Adding a route

1. Add the path to `lib/config/routes.ts`.
2. Create `src/app/(portal)/recruiter/<segment>/page.tsx` with metadata + view.
3. Build the view in `apps/recruiter/components/`.
4. If it needs a sidebar entry, add it to `apps/recruiter/constants/navigation.ts` with the
   permissions that reveal it.
5. If it needs stricter access than the group default, pass `requiredPermissions` to a nested
   `RouteGuard`.

---

## Adding a portal

The structure anticipates this:

1. `apps/<portal>/` — components, constants, hooks, types.
2. `src/app/(portal)/<portal>/` — routes.
3. A navigation config alongside `RECRUITER_NAVIGATION`.
4. `homeRouteForRole()` in `lib/rbac/permissions.ts` already maps every role to its landing route.

No existing route, layout, or guard changes.

---

**Next:** [06 · Authentication](06-authentication.md)
