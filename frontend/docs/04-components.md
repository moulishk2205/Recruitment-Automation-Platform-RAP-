# 04 · Component Reference

Every shared component, its props, and when to use it. Screen-level views live in
`apps/recruiter/components/` and are listed at the end.

---

## `components/ui/` — primitives

### `Button` — `components/ui/button.tsx`

| Prop          | Type                                                                          | Default   |
| ------------- | ----------------------------------------------------------------------------- | --------- |
| `variant`     | `primary \| secondary \| tertiary \| ghost \| text \| destructive \| outline` | `primary` |
| `size`        | `sm \| md \| lg \| icon`                                                      | `md`      |
| `loading`     | `boolean` — shows a spinner and disables the button                           | `false`   |
| `loadingText` | `string` — replaces the label while loading                                   | —         |
| `asChild`     | `boolean` — render as the child element (for links)                           | `false`   |

Variants map to the brand button hierarchy: `primary` is gold-filled, `secondary` is a teal
outline, `text` is an inline link-style action.

```tsx
<Button loading={isSubmitting} loadingText="Signing in…">Sign in</Button>
<Button variant="secondary"><Sparkles aria-hidden="true" />Run AI sourcing</Button>
<Button asChild><Link href={ROUTES.recruiter.candidates}>View all</Link></Button>
```

> With `asChild`, `loading` is ignored — Radix `Slot` forwards to exactly one child, so the spinner
> cannot be injected. Use a normal button when you need a loading state.

---

### `Card` — `components/ui/card.tsx`

`Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `CardFooter`.
Plain layout components; all accept `className`.

Use `<CardContent className="p-0">` when embedding a table or a state component so it can span the
full card width.

---

### `Badge` / `StatusBadge` — `components/ui/badge.tsx`

`Badge` variants: `neutral | primary | success | warning | danger | info`.

**`StatusBadge`** takes `status: CandidateStatus` and renders the brand status colour with a dot and
label. **Prefer it over `Badge` for lifecycle status** — it guarantees status is never conveyed by
colour alone.

```tsx
<StatusBadge status="SHORTLISTED" />
<Badge variant="warning">CRITICAL</Badge>
```

---

### `Input` — `components/ui/input.tsx`

Adds `invalid?: boolean`, which applies the error border and sets `aria-invalid`. Font size is
`text-base md:text-sm` to prevent iOS zoom.

### `Label` — `components/ui/label.tsx`

Radix label. `required?: boolean` appends a decorative asterisk. Always pair with the control's `id`.

### `Select` — `components/ui/select.tsx`

Native `<select>` styled to the design system, with `options: {value,label}[]` and an optional
`placeholder` (rendered as an empty-value option). Native gives correct keyboard and screen-reader
behaviour everywhere and the platform picker on mobile. Reach for a Radix listbox only if you need
multi-select or rich option rows.

### `Table` — `components/ui/table.tsx`

`Table`, `TableHeader`, `TableBody`, `TableRow`, `TableHead`, `TableCell`. The `Table` wrapper owns
`overflow-x-auto`, so wide tables scroll inside their container and never push the page sideways.

**Most screens should use `DataTable` instead** — see below.

### `Avatar` — `components/ui/avatar.tsx`

`name` (required, also the accessible name), optional `src`, `size: sm | md | lg`. Falls back to
initials, which is the normal case until candidate media is served.

### `Tabs` — `components/ui/tabs.tsx`

Radix tabs: `Tabs`, `TabsList`, `TabsTrigger`, `TabsContent`. Used by Settings and Interviews.

### `Skeleton` — `components/ui/skeleton.tsx`

Pulsing placeholder, `aria-hidden`. Always size it to match the real content so nothing reflows.

---

## `components/states/` — the four data states

The core of the current architecture. See [09 · State & Data Fetching](09-state-and-data.md) for
the decision rules.

### `AsyncContent<TData>` — `components/states/async-content.tsx`

Single decision point for a data-driven region.

| Prop       | Type                         | Purpose                                     |
| ---------- | ---------------------------- | ------------------------------------------- |
| `query`    | TanStack query result        | Source of state                             |
| `loading`  | `ReactNode`                  | Skeleton matching the real content          |
| `empty`    | `ReactNode`                  | Rendered when the result is genuinely empty |
| `resource` | `string`                     | Human name, used by the pending state       |
| `endpoint` | `string`                     | e.g. `GET /requirements`                    |
| `dense`    | `boolean`                    | Compact padding inside cards                |
| `children` | `(data: TData) => ReactNode` | Success renderer                            |

Order matters: **backend-pending is reported before generic error**, so the user is told "not built
yet" rather than "something broke"; emptiness is only claimed after a successful response.

```tsx
<AsyncContent
  query={query}
  resource="Hiring metrics"
  endpoint="GET /analytics/recruiter/dashboard"
  loading={<LoadingCards count={4} />}
>
  {(data) => <MetricGrid metrics={data.metrics} />}
</AsyncContent>
```

### `BackendPendingState`

`resource`, `endpoint?`, `dense?`. "Awaiting backend" + the endpoint it needs. Use when the UI is
built but the API does not exist. **Not** an error and **not** empty.

### `EmptyState`

`icon?`, `title`, `description?`, `action?`, `secondaryAction?`, `dense?`. The request succeeded and
returned nothing.

### `ErrorState`

`error`, `onRetry?`, `title?`, `dense?`. Derives a user-facing message via `toUserMessage()`, shows
the backend `traceId` when present, and hides retry for non-retryable errors.

### Loading skeletons

`LoadingRows`, `LoadingCards`, `LoadingChart`, `LoadingTable` — shaped to mirror the layouts they
stand in for.

---

## `components/shared/` — composites

### `DataTable<TRow>` — `components/shared/data-table.tsx`

The list-view workhorse. **Header row and pagination chrome always render**; only the body swaps
between loading → pending → error → empty → rows. This is why the information architecture is
complete before any API exists.

| Prop                               | Type                       |
| ---------------------------------- | -------------------------- |
| `columns`                          | `DataColumn<TRow>[]`       |
| `query`                            | TanStack query of `TRow[]` |
| `resource`, `endpoint`             | `string`                   |
| `rowKey`                           | `(row) => string`          |
| `onRowClick?`                      | `(row) => void`            |
| `emptyTitle?`, `emptyDescription?` | `string`                   |

```ts
interface DataColumn<TRow> {
  id: string;
  header: string;
  cell: (row: TRow) => ReactNode;
  className?: string;
  hideOnMobile?: boolean; // hidden below lg
}
```

Mark secondary columns `hideOnMobile` — on a 375px viewport the candidates table correctly reduces
to Candidate / AI match / Status.

### `DataToolbar` — `components/shared/data-toolbar.tsx`

Search + filters + active-filter chips + "Clear all".

| Prop                 | Type                  |
| -------------------- | --------------------- |
| `searchValue`        | `string`              |
| `onSearchChange`     | `(v: string) => void` |
| `searchPlaceholder?` | `string`              |
| `filters?`           | `ToolbarFilter[]`     |
| `actions?`           | `ReactNode`           |

`ToolbarFilter` is `{ id, label, options, value, onChange }`. Filters drive local state today and
become query parameters when the list endpoints land — the control surface does not change.

### `PageHeader` — `components/shared/page-header.tsx`

`title`, `description?`, `actions?`. Renders the page `<h1>`. Every portal screen starts with one.

### `RapLogo` — `components/shared/rap-logo.tsx`

`variant: wordmark | full | mark`, `size: sm | md | lg`, `onDark?`. Built from type, so it stays
crisp at any size and inherits the loaded brand font.

### `AppProviders` — `components/shared/providers.tsx`

Wraps the tree in QueryClient → ThemeProvider → AuthProvider, plus the toaster. Mounted once in
`src/app/layout.tsx`. The QueryClient is created lazily inside the component so each session gets an
isolated cache.

---

## `components/layout/`

| Component          | Notes                                                                  |
| ------------------ | ---------------------------------------------------------------------- |
| `PortalShell`      | Full chrome: collapsible rail, mobile drawer, topbar, scrollable main. |
| `Sidebar`          | Permission-filtered navigation from `RECRUITER_NAVIGATION`.            |
| `Topbar`           | Search, theme toggle, notifications, profile, sign out.                |
| `DevPreviewBanner` | Amber preview banner. Stubbed out of production builds.                |

---

## `components/auth/`

### `Can` — declarative permission gate

```tsx
<Can permission={PERMISSIONS.REQUIREMENT_CREATE}>
  <Button>New requirement</Button>
</Can>
```

Props: `permission`, `anyOf`, `allOf`, `role`, `fallback`. **Presentation only** — hiding a control
is a usability affordance, never a security boundary.

### `RouteGuard`

Wraps a protected subtree. `requiredPermissions?`, `allowedRoles?`. Shows a spinner while the
session initialises, redirects when unauthenticated, renders `ForbiddenState` when the user lacks
access. Applied once in `src/app/(portal)/layout.tsx`.

### `ForbiddenState` / `DevPreviewEntry`

403 view; and the development-only sign-in shortcut (stubbed out of production builds).

---

## `apps/recruiter/components/` — screen views

Each is a client component rendered by a thin route page.

| View               | Screen       | Structure                                                       |
| ------------------ | ------------ | --------------------------------------------------------------- |
| `LoginForm`        | Sign in      | RHF + Zod, show/hide password, per-field backend errors         |
| `DashboardView`    | Dashboard    | KPI row, funnel, candidates-by-stage, activity                  |
| `RequirementsView` | Requirements | Toolbar + 3 filters + 6-column table                            |
| `CandidatesView`   | Candidates   | Toolbar + 3 filters, avatar cell, match-score bar, status pills |
| `PipelineView`     | Pipeline     | 6-stage kanban, board-level pending notice                      |
| `SubmissionsView`  | Submissions  | Toolbar + status filter + table                                 |
| `InterviewsView`   | Interviews   | Upcoming/Today/Past tabs, mode filter, list rows                |
| `ReportsView`      | Reports      | Period select + 4 analytics panels                              |
| `SettingsView`     | Settings     | 5 tabs; theme and Access are genuinely functional               |

> **Pipeline detail worth copying.** The board is one query, so its unavailability is reported
> **once** above the board and each column shows an inert drop zone. Repeating the pending state in
> all six columns implied six independent failures.

> **Settings detail worth copying.** Panels that are genuinely client-side — the theme selector, and
> the Access tab listing the 22 real permissions resolved from the RBAC map — actually work. Only
> server-backed panels show pending. Do not fake a pending state for something that already works.

---

**Next:** [05 · Routing](05-routing.md)
