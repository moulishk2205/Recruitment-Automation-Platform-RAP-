# 07 · RBAC & Permissions

Defined in [`lib/rbac/permissions.ts`](../lib/rbac/permissions.ts).

> **The backend is the authority.** Everything here is defence-in-depth for presentation. Hiding a
> button is a usability affordance, never a security control. Every privileged operation must be
> authorised server-side, independently.

---

## Roles

| Role          | Portal    | Description                                            |
| ------------- | --------- | ------------------------------------------------------ |
| `RECRUITER`   | Recruiter | Primary operational user. **Only portal built in v1.** |
| `EMPLOYER`    | Employer  | Client — raises requirements, approves candidates      |
| `CANDIDATE`   | Candidate | Applies, tracks status, schedules interviews           |
| `SUPPORT`     | Support   | Tickets, helpdesk, onboarding                          |
| `ADMIN`       | Admin     | User management, configuration, audit                  |
| `SUPER_ADMIN` | Admin     | Admin + role management                                |

A user may hold multiple roles; permissions are the union.

`homeRouteForRole(role)` maps each role to its landing route. Only the recruiter route exists today;
the rest resolve as the portals are built.

---

## Permission format

`<domain>:<action>` — deliberately granular. Coarse permissions are the ones you cannot un-ship.

## Catalogue

| Domain          | Permission           | Grants                          |
| --------------- | -------------------- | ------------------------------- |
| **Requirement** | `requirement:view`   | View requirements               |
|                 | `requirement:create` | Create                          |
|                 | `requirement:update` | Edit                            |
|                 | `requirement:delete` | Delete                          |
|                 | `requirement:close`  | Close / mark filled             |
| **Candidate**   | `candidate:view`     | View profiles                   |
|                 | `candidate:create`   | Add manually                    |
|                 | `candidate:update`   | Edit                            |
|                 | `candidate:contact`  | Email / call / message          |
| **Sourcing/AI** | `sourcing:run`       | Trigger AI sourcing             |
|                 | `ai:match:view`      | See match scores                |
|                 | `ai:match:override`  | Override an AI recommendation   |
| **Pipeline**    | `pipeline:view`      | View the board                  |
|                 | `pipeline:move`      | Move between stages             |
| **Submission**  | `submission:view`    | View submissions                |
|                 | `submission:create`  | Submit to a client              |
| **Interview**   | `interview:view`     | View schedule                   |
|                 | `interview:schedule` | Schedule / reschedule           |
|                 | `interview:cancel`   | Cancel                          |
| **Offer**       | `offer:view`         | View offers                     |
|                 | `offer:create`       | Draft                           |
|                 | `offer:approve`      | Approve (employer-side)         |
| **Reporting**   | `report:view`        | View analytics                  |
|                 | `report:export`      | Export CSV / scheduled reports  |
| **Admin**       | `user:manage`        | Manage users                    |
|                 | `role:manage`        | Assign roles (SUPER_ADMIN only) |
|                 | `audit:view`         | Audit logs                      |
|                 | `settings:manage`    | Platform configuration          |
| **Support**     | `ticket:view`        | View tickets                    |
|                 | `ticket:manage`      | Work tickets                    |

---

## Role → permission map

| Role          | Permissions                                                                                                                                                     |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RECRUITER`   | **22** — all requirement (except delete), candidate, sourcing/AI, pipeline, submission, interview, `offer:view`, `offer:create`, `report:view`, `report:export` |
| `EMPLOYER`    | `requirement:view/create`, `candidate:view`, `submission:view`, `interview:view`, `offer:view`, **`offer:approve`**, `report:view`                              |
| `CANDIDATE`   | `interview:view`, `offer:view`                                                                                                                                  |
| `SUPPORT`     | `ticket:view/manage`, `requirement:view`, `candidate:view`                                                                                                      |
| `ADMIN`       | Recruiter + Support + `user:manage`, `audit:view`, `settings:manage`                                                                                            |
| `SUPER_ADMIN` | Admin + `role:manage`                                                                                                                                           |

Two deliberate asymmetries:

- `offer:approve` belongs to **EMPLOYER**, not RECRUITER. Recruiters draft; clients approve.
- `requirement:delete` is granted to **no role** by default. Requirements are closed, not deleted —
  the audit trail matters more than tidiness.

You can see the live resolved set for the signed-in user at **Settings → Access**.

---

## Resolution

```ts
resolvePermissions(roles, explicit?) → ReadonlySet<Permission>
```

If the backend supplies a non-empty `permissions[]` on the user, **that wins**, allowing per-user
grants beyond the role map. Otherwise permissions are the union of the role map for the user's roles.

> **Backend note:** omit `permissions` entirely (or send `[]`) to use the role map. Send it only
> when you genuinely mean "this exact set" — a partial list will _replace_, not extend, the role
> defaults.

---

## Using permissions

### Conditional UI

```tsx
<Can permission={PERMISSIONS.REQUIREMENT_CREATE}>
  <Button>New requirement</Button>
</Can>

<Can anyOf={[PERMISSIONS.REPORT_VIEW, PERMISSIONS.REPORT_EXPORT]} fallback={<Locked />}>
  <Reports />
</Can>
```

Props: `permission` · `anyOf` · `allOf` · `role` · `fallback`.

### Imperative

```tsx
const { hasPermission, hasAnyPermission, hasRole } = useAuth();
if (!hasPermission(PERMISSIONS.PIPELINE_MOVE)) return;
```

### Route level

```tsx
<RouteGuard requiredPermissions={[PERMISSIONS.REPORT_VIEW]}>…</RouteGuard>
```

`requiredPermissions` passes when the user holds **any one** of them.

### Navigation

`apps/recruiter/constants/navigation.ts` declares the permissions that reveal each item; `Sidebar`
filters sections and hides any that end up empty. Navigation is therefore derived from grants rather
than hard-coded per role — which is what makes adding portals additive.

```ts
{ label: "Pipeline", href: ROUTES.recruiter.pipeline, icon: KanbanSquare,
  permissions: [PERMISSIONS.PIPELINE_VIEW] }
```

An empty `permissions: []` means always visible (used for Settings).

---

## Adding a permission

1. Add the constant to `PERMISSIONS`.
2. Add it to every role array that should hold it.
3. Gate the UI with `Can` or `hasPermission`.
4. **Tell the backend team** — it must be enforced server-side to mean anything.

---

**Next:** [08 · API Contracts](08-api-contracts.md)
