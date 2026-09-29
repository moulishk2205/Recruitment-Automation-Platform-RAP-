# 01 · Getting Started

Onboarding guide for developers joining the RAP frontend.

---

## 1. Prerequisites

| Tool    | Version | Notes                                                    |
| ------- | ------- | -------------------------------------------------------- |
| Node.js | ≥ 20.9  | Next.js 15 requirement. Node 20 LTS or 22 recommended.   |
| npm     | ≥ 10    | The repo is npm-based; `package-lock.json` is committed. |
| Git     | any     |                                                          |

No database, Docker, or backend service is required to run the frontend.

---

## 2. First run

```bash
git clone <repo-url> RAP_frontend
cd RAP_frontend
npm install
cp .env.example .env.local
npm run dev
```

The dev server starts on <http://localhost:3000>.

`.env.local` is git-ignored. `.env.example` is the committed contract — when you add a variable,
add it there too.

---

## 3. Environment variables

All are `NEXT_PUBLIC_*` because the frontend has no server-side secrets. They are validated at
startup by `lib/config/env.ts`; an invalid value throws immediately rather than failing later.

| Variable                                   | Default                 | Purpose                                                                                                           |
| ------------------------------------------ | ----------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_API_BASE_URL`                 | _(empty)_               | Backend origin. **Empty means "no backend"** — the API layer short-circuits and screens show their pending state. |
| `NEXT_PUBLIC_API_TIMEOUT_MS`               | `30000`                 | Per-request timeout.                                                                                              |
| `NEXT_PUBLIC_APP_URL`                      | `http://localhost:3000` | Used for absolute links and redirects.                                                                            |
| `NEXT_PUBLIC_SESSION_IDLE_TIMEOUT_MINUTES` | `30`                    | Idle minutes before automatic sign-out.                                                                           |
| `NEXT_PUBLIC_TOKEN_REFRESH_LEEWAY_SECONDS` | `60`                    | Refresh this many seconds before access-token expiry.                                                             |
| `NEXT_PUBLIC_ENABLE_QUERY_DEVTOOLS`        | `false`                 | Shows TanStack Query devtools.                                                                                    |
| `NEXT_PUBLIC_DEV_PREVIEW`                  | `false`                 | Development preview mode — see below.                                                                             |

---

## 4. Development preview mode

Because the backend does not exist yet, protected screens would otherwise be unreachable. Preview
mode solves exactly that and nothing more.

```bash
# .env.local
NEXT_PUBLIC_DEV_PREVIEW=true
```

Then either open <http://localhost:3000/recruiter/dashboard> directly, or click
**Continue in Developer Preview** on the sign-in page.

### What it does

- Satisfies the route guards so protected layouts render.
- Shows a permanent amber banner so the session is never mistaken for a real one.

### What it deliberately does not do

- **No JWT is minted.** `tokenStore` stays empty; no request carries an Authorization header.
- **No API call is stubbed.** Data panels still render `BackendPendingState`.
- **No business data is invented** — no candidates, requirements, or metrics.
- The identity placeholder is "Development Preview", deliberately not a plausible person. Do not
  replace it with one.

### How it stays out of production

Two independent safeguards in `next.config.ts`:

1. `lib/config/dev-preview.ts`, `components/layout/dev-preview-banner.tsx`, and
   `components/auth/dev-preview-entry.tsx` are **aliased to inert `.stub` files** for every
   non-development build (both webpack and Turbopack), so the code is absent from the bundle rather
   than merely disabled.
2. Setting `NEXT_PUBLIC_DEV_PREVIEW=true` for a production build is a **hard build failure**.

> A `process.env.NODE_ENV` check alone is **not** sufficient. The guard evaluates to `false`
> correctly, but bundlers do not reliably constant-fold an exported binding across module
> boundaries, so the code still ships. This was verified by grepping `.next/` after a build. Use the
> alias mechanism when adding any new dev-only module.

---

## 5. Daily workflow

```bash
npm run dev         # develop
npm run typecheck   # tsc --noEmit
npm run lint        # eslint
npm run format      # prettier --write
npm run build       # verify the production build
```

Before opening a pull request, all four of `typecheck`, `lint`, `format:check`, and `build` must
pass. `next.config.ts` sets `ignoreBuildErrors: false` and `ignoreDuringBuilds: false`, so a broken
type or lint rule fails the build rather than shipping.

> **Do not run `npm run build` while `npm run dev` is running in the same directory.** The build
> clears `.next/`, and the dev server will start throwing `ENOENT` errors. Stop the dev server
> first, or build from a separate checkout.

---

## 6. Adding a feature

The repository has one shape for this. Follow it and screens stay consistent.

1. **Contract** — add or extend a Zod schema in `lib/api/contracts/`.
2. **Service** — add a typed method in `lib/api/services/` that calls `apiClient` and parses the
   response through the schema. Add a query key alongside it.
3. **View** — build the screen in `apps/recruiter/components/`, fetching with `useQuery` and
   rendering through `AsyncContent` (or `DataTable` for list views).
4. **Route** — add a thin `page.tsx` under `src/app/(portal)/recruiter/` that sets `metadata` and
   renders the view.
5. **Navigation** — if it needs a sidebar entry, add it to
   `apps/recruiter/constants/navigation.ts` with the permissions that reveal it.

Route pages stay thin on purpose: they are server components that own metadata only, so the
interactive view can be a client component without making the whole route client-rendered.

---

## 7. Conventions

- **Imports** use path aliases — `@/components/*`, `@/lib/*`, `@/hooks/*`, `@/apps/*`,
  `@/styles/*`. `@/*` alone resolves to `src/*`.
- **Client components** need `"use client"`. Keep it as low in the tree as possible.
- **Icons** come from `lucide-react`. Never use emoji as icons.
- **Colours** come from semantic tokens (`bg-primary`, `text-muted-foreground`), not raw hex.
- **Interactive elements** need `cursor-pointer`, a visible focus state, and an accessible name.
- **Comments** explain _why_, not _what_.

---

## 8. Where to look when

| Question                        | File                      |
| ------------------------------- | ------------------------- |
| What endpoints exist?           | `lib/api/services/`       |
| What does a response look like? | `lib/api/contracts/`      |
| How is a request authenticated? | `lib/api/client.ts`       |
| How does sign-in work?          | `hooks/use-auth.tsx`      |
| Who can see what?               | `lib/rbac/permissions.ts` |
| What routes exist?              | `lib/config/routes.ts`    |
| What are the brand colours?     | `styles/globals.css`      |
| How do I show "no data yet"?    | `components/states/`      |

---

**Next:** [02 · Folder Structure](02-folder-structure.md)
