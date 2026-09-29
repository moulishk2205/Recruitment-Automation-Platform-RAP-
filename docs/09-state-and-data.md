# 09 · State & Data Fetching

How data flows, and the four states every data surface must handle.

---

## 1. Layers

```
Component
   ↓ useQuery
Service          lib/api/services/    typed method + Zod parse
   ↓
apiClient        lib/api/client.ts    auth header, refresh, error normalisation
   ↓
Backend
```

Rules:

- **Components never call `fetch`.** They call a service through TanStack Query.
- **Services never return unvalidated data.** Every response is parsed by a Zod schema.
- **`apiClient` is the only place** that knows about tokens, refresh, or HTTP status codes.

---

## 2. State ownership

| Kind                  | Owned by                                   |
| --------------------- | ------------------------------------------ |
| Server data           | TanStack Query                             |
| Session / user        | `AuthProvider` (React context)             |
| Theme                 | `next-themes`                              |
| Filters, search, tabs | Local `useState` in the view               |
| Access token          | `lib/auth/token-store.ts` (module closure) |

There is no Redux/Zustand/Jotai, and none is needed: nearly all state here is either server cache or
local UI state.

---

## 3. Query configuration

Defaults set in `components/shared/providers.tsx`:

```ts
staleTime: 60_000,
gcTime:    5 * 60_000,
refetchOnWindowFocus: false,
retry: (failureCount, error) => {
  if (isNotImplemented(error) || isServiceUnavailable(error)) return false;
  return failureCount < 2;
},
mutations: { retry: false }
```

Retrying is pointless while the backend is absent or a route genuinely returns 501 — failing fast
lets the pending state appear immediately instead of after three timeouts.

### Query keys

Colocated with the service that owns them, so a key and its fetcher cannot drift:

```ts
export const recruitmentKeys = {
  requirements: (params?) => ["requirements", params ?? {}] as const,
  requirement: (id) => ["requirements", id] as const,
  candidates: (params?) => ["candidates", params ?? {}] as const,
  // …
};
```

Include every parameter that affects the result. Filters are part of the key, so changing a filter
refetches naturally.

---

## 4. The four states

Every data surface handles all four. Conflating them is what makes an app feel broken.

| State               | Meaning                         | Component             |
| ------------------- | ------------------------------- | --------------------- |
| **Loading**         | Request in flight               | `Loading*` skeletons  |
| **Backend pending** | The endpoint does not exist yet | `BackendPendingState` |
| **Error**           | Something failed                | `ErrorState`          |
| **Empty**           | Succeeded, returned nothing     | `EmptyState`          |

`AsyncContent` encodes the decision order:

```
isPending                    → loading
isError + isBackendPending   → BackendPendingState
isError                      → ErrorState (+ retry)
data is empty                → EmptyState
otherwise                    → children(data)
```

**Backend-pending is checked before generic error** so the user is told "not built yet" rather than
"something broke". **Empty is only claimed after a success** — otherwise a failed request would
falsely read as "no candidates".

```tsx
<AsyncContent
  query={query}
  resource="Hiring metrics"
  endpoint="GET /analytics/recruiter/dashboard"
  loading={<LoadingCards count={4} />}
  empty={<EmptyState title="No activity yet" />}
>
  {(data) => <MetricGrid metrics={data.metrics} />}
</AsyncContent>
```

For list views, `DataTable` applies the same logic while keeping headers and pagination visible.

### Skeletons must match the layout

Reserve the same footprint as the real content. A skeleton of the wrong size causes a visible jump —
worse than a spinner.

---

## 5. Error taxonomy

`lib/api/errors.ts` normalises every failure to an `ApiError` with a `kind`, so components branch on
meaning rather than parsing messages or status codes.

```
not_implemented · service_unavailable · network · timeout · unauthorized
forbidden · not_found · validation · conflict · rate_limited · server · unknown
```

| Helper                | Use                                              |
| --------------------- | ------------------------------------------------ |
| `isApiError(e)`       | Type guard                                       |
| `isBackendPending(e)` | 501 / no base URL → show the pending state       |
| `toUserMessage(e)`    | Safe user-facing sentence; never leaks internals |
| `error.isRetryable`   | Whether to offer "Try again"                     |
| `error.issues`        | Field errors for forms                           |
| `error.traceId`       | Support correlation, shown in `ErrorState`       |

Two errors are thrown by the frontend itself:

- **`ServiceUnavailableError`** — `NEXT_PUBLIC_API_BASE_URL` is empty. Every call short-circuits
  before hitting the network.
- **`NotImplementedError`** — for a service method whose endpoint does not exist yet. This is
  deliberate scaffolding, **not a stub to delete**: when the route lands, only the method body
  changes; call sites, types, and UI states stay as they are.

---

## 6. Forms

React Hook Form + Zod, with schemas colocated with the service that submits them.

```tsx
const {
  register,
  handleSubmit,
  setError,
  formState: { errors, isSubmitting },
} = useForm<LoginRequest>({ resolver: zodResolver(loginRequestSchema) });
```

Pattern for submission:

1. Clear previous form-level error.
2. `await` the service call.
3. On `isBackendPending` → show the pending notice, not an error.
4. On `error.issues` → map each onto its field with `setError`.
5. Otherwise → form-level message from `toUserMessage`.

Accessibility: every input has a `<Label htmlFor>`, `aria-invalid` via `invalid`, and
`aria-describedby` pointing at its error text.

---

## 7. Adding a data-driven screen

```ts
// 1. contract — lib/api/contracts/
export const thingSchema = z.object({ id: z.string(), name: z.string() });

// 2. service — lib/api/services/
export const thingsService = {
  async list(params?: ListParams): Promise<Thing[]> {
    const data = await apiClient.get<unknown>("/things", { query: { search: params?.search } });
    return z.array(thingSchema).parse(data);
  },
};
export const thingKeys = { list: (p?) => ["things", p ?? {}] as const };
```

```tsx
// 3. view — apps/recruiter/components/
const query = useQuery({
  queryKey: thingKeys.list({ search }),
  queryFn: () => thingsService.list({ search }),
});

return (
  <DataTable
    columns={columns}
    query={query}
    resource="Things"
    endpoint="GET /things"
    rowKey={(row) => row.id}
  />
);
```

The screen is complete before the endpoint exists — it will render the pending state until the
backend answers, then render rows with no further edits.

---

**Next:** [10 · Backend Integration](10-backend-integration.md)
