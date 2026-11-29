# 02 · Folder Structure

The top-level layout matches the approved RAP architecture diagram and **must not be changed**.
No monorepo tooling, no renamed folders, no additional application directories.

---

## Top level

```
RAP_frontend/
├── apps/            Portal feature modules
├── src/             Next.js App Router routes + middleware
├── components/      Shared, portal-agnostic components
├── hooks/           Shared React hooks
├── lib/             Non-React logic: API, auth, RBAC, config, utils
├── styles/          Global stylesheet and design tokens
├── public/          Static assets
├── tests/           unit / integration / e2e
├── docs/            This documentation
├── .env.example     Environment contract
├── Dockerfile       Production image
├── next.config.ts   Build config (incl. dev-preview stripping)
└── package.json
```

### `apps/` and `src/` — how they relate

The diagram lists both, and they do different jobs:

- **`src/app/`** is the Next.js **router**. Files here are routes: thin server components that set
  page metadata and render a view. They contain no business logic.
- **`apps/<portal>/`** is a portal's **feature module** — the views, portal-specific hooks, types,
  and constants that make up that product surface.

This keeps routing separate from features and makes adding the next portal additive: create
`apps/employer/`, add `src/app/(portal)/employer/` routes, extend the navigation config. Nothing
existing is restructured.

```
apps/
└── recruiter/
    ├── components/      Screen-level views (dashboard-view, candidates-view, …)
    ├── constants/       navigation.ts — permission-gated sidebar config
    ├── hooks/           Recruiter-only hooks
    └── types/           Recruiter-only types
```

> **Rule of thumb:** if a second portal would reuse it, it belongs in `components/`, `hooks/`, or
> `lib/`. If only the Recruiter Portal will ever use it, it belongs in `apps/recruiter/`.

---

## `src/` — routing

```
src/
├── app/
│   ├── (auth)/                  Public route group
│   │   ├── layout.tsx           Split brand panel + form
│   │   ├── login/
│   │   ├── forgot-password/
│   │   └── reset-password/
│   ├── (portal)/                Protected route group
│   │   ├── layout.tsx           RouteGuard + PortalShell
│   │   └── recruiter/
│   │       ├── dashboard/  requirements/  candidates/  pipeline/
│   │       └── submissions/  interviews/  reports/  settings/
│   ├── layout.tsx               Root: fonts, providers, skip link
│   └── page.tsx                 `/` → redirect to sign-in
└── middleware.ts                Edge route protection
```

Route groups `(auth)` and `(portal)` do not appear in URLs. They exist so the two layouts — public
split-screen versus authenticated shell — can differ without repeating guards on every page.

---

## `components/` — shared UI

```
components/
├── ui/          Primitives: button, card, badge, input, label, table,
│                avatar, tabs, select, skeleton
├── layout/      App chrome: sidebar, topbar, portal-shell, dev-preview-banner
├── shared/      Composite: providers, page-header, data-table, data-toolbar, rap-logo
├── states/      loading / empty / error / backend-pending + AsyncContent
├── auth/        Can, RouteGuard, ForbiddenState, DevPreviewEntry
└── charts/      (reserved — chart wrappers)
```

`components/states/` is the most important directory in the repository right now. Until the backend
exists, those five components are what every data surface actually renders. See
[09 · State & Data Fetching](09-state-and-data.md).

---

## `lib/` — logic without React

```
lib/
├── api/
│   ├── client.ts          fetch wrapper: auth headers, refresh, error normalisation
│   ├── errors.ts          ApiError taxonomy + NotImplementedError / ServiceUnavailableError
│   ├── contracts/         Zod schemas mirroring backend DTOs
│   └── services/          One typed module per domain
├── auth/
│   ├── types.ts           AuthUser, tokens, session types
│   └── token-store.ts     In-memory access-token store
├── rbac/permissions.ts    Roles, permissions, role→permission map
├── config/
│   ├── brand.ts           Brand strings, status vocabulary, match-score bands
│   ├── env.ts             Validated environment
│   ├── routes.ts          Central route table
│   └── dev-preview.ts     Development preview mode (+ .stub.ts)
└── utils/cn.ts            Tailwind-aware class merge
```

Nothing in `lib/` imports React (except types). It is all callable from tests and server code.

---

## Path aliases

Configured in `tsconfig.json`. Longest prefix wins, so `@/components/*` resolves before `@/*`.

| Alias            | Resolves to      |
| ---------------- | ---------------- |
| `@/apps/*`       | `./apps/*`       |
| `@/components/*` | `./components/*` |
| `@/hooks/*`      | `./hooks/*`      |
| `@/lib/*`        | `./lib/*`        |
| `@/styles/*`     | `./styles/*`     |
| `@/tests/*`      | `./tests/*`      |
| `@/*`            | `./src/*`        |

---

## Where new code goes

| You are adding…                  | Put it in                            |
| -------------------------------- | ------------------------------------ |
| A Recruiter Portal screen        | `apps/recruiter/components/`         |
| A route for that screen          | `src/app/(portal)/recruiter/<name>/` |
| A button/input/table primitive   | `components/ui/`                     |
| Something two portals will share | `components/shared/`                 |
| An API call                      | `lib/api/services/`                  |
| The shape of an API response     | `lib/api/contracts/`                 |
| A permission                     | `lib/rbac/permissions.ts`            |
| A route path                     | `lib/config/routes.ts`               |
| A brand colour or token          | `styles/globals.css`                 |

---

**Next:** [03 · Design System](03-design-system.md)
