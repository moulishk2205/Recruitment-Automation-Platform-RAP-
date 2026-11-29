# 12 · Operations Portal — Backend Capability Audit (Phase 2, Step 1–2)

Audited 2026-07-29 against the running backend. No frontend code written yet — this document
is the prerequisite deliverable for Step 3.

**Role under audit:** `RESOURCE_MANAGER` (`rm@spairotech.com`), 35 effective permissions.

---

## 1. The decisive finding

Submissions and requirements each carry **two status fields**, and only one of them is the
workflow state Operations acts on:

| Field              | Purpose                            | Example values                                                                                          |
| ------------------ | ---------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `status`           | Simplified, recruiter-facing label | `SUBMITTED`, `CLIENT_REVIEW`, `INTERVIEW`                                                               |
| **`domainStatus`** | **Real workflow state machine**    | `PENDING_RM_APPROVAL`, `RM_APPROVED`, `RM_CHANGES_REQUESTED`, `CLIENT_SUBMITTED`, `INTERVIEW_REQUESTED` |

The existing `submissionSchema` and `requirementSchema` **ignore `domainStatus` entirely** — it is
tolerated as an unknown extra field. The entire Operations Portal keys off it: the RM review queue
_is_ `domainStatus === "PENDING_RM_APPROVAL"`.

Live data confirms one submission is genuinely awaiting RM approval right now:

```
submissions  domainStatus: CLIENT_SUBMITTED · INTERVIEW_REQUESTED · PENDING_RM_APPROVAL
requirements domainStatus: OPEN · ASSIGNED · SOURCING · SHORTLISTED · DRAFT · CLOSED
             assignedRecruiterId: "" (unassigned) · usr-recruiter
```

**Action for Step 3:** extend `submissionSchema` / `requirementSchema` with `domainStatus` and
`assignedRecruiterId`. This is additive — no existing screen changes.

---

## 2. Capability matrix

Verified live. All GETs returned **200** for the `RESOURCE_MANAGER` token.

### Submission review chain — the core of this portal

| Endpoint                               | Method | Purpose                    | Permission                 | Request DTO                                                          | Response                       | Status                 |
| -------------------------------------- | ------ | -------------------------- | -------------------------- | -------------------------------------------------------------------- | ------------------------------ | ---------------------- |
| `/submissions`                         | GET    | Review queue source        | `submission:view`          | `ListSubmissionsQueryDto` (status, candidateId, requirementId, page) | `SubmissionView[]`             | ✅                     |
| `/submissions/:id`                     | GET    | Single submission          | `submission:view`          | —                                                                    | `SubmissionView`               | ✅                     |
| `/submissions/:id/timeline`            | GET    | State-change history       | `submission:view`          | —                                                                    | `{status, at, byId, byRole}[]` | ✅                     |
| `/submissions/:id/rm/approve`          | POST   | **RM approves**            | `submission:approve`       | `RmDecisionDto {notes?}`                                             | `SubmissionView`               | ✅                     |
| `/submissions/:id/rm/reject`           | POST   | **RM rejects**             | `submission:approve`       | `RmDecisionDto {notes?}`                                             | `SubmissionView`               | ✅                     |
| `/submissions/:id/rm/request-changes`  | POST   | **Send back to recruiter** | `submission:review`        | `RmDecisionDto {notes?}`                                             | `SubmissionView`               | ✅                     |
| `/submissions/:id/compliance-precheck` | POST   | Run compliance gate        | `submission:create`        | —                                                                    | result                         | ✅                     |
| `/submissions/:id/am/submit-to-client` | POST   | AM step (not RM)           | `submission:client_submit` | —                                                                    | —                              | ⛔ RM lacks permission |

### Requirement assignment

| Endpoint                                            | Method | Purpose                  | Permission                      | Request DTO                                                              | Status |
| --------------------------------------------------- | ------ | ------------------------ | ------------------------------- | ------------------------------------------------------------------------ | ------ |
| `/requirements`                                     | GET    | Queue + assignment state | `requirement:view`              | `ListRequirementsQueryDto` (status, priority, assignedRecruiterId, page) | ✅     |
| `/requirements/:id/assign`                          | POST   | **Assign a recruiter**   | `requirement:assign`            | `AssignRecruiterDto {recruiterId}`                                       | ✅     |
| `/requirements/:id/open` `/hold` `/close` `/cancel` | POST   | Lifecycle control        | `requirement:update` / `:close` | — / `DeclineRequirementDto`                                              | ✅     |
| `/requirements/:id/sourcing`                        | POST   | Move to sourcing         | `requirement:update`            | —                                                                        | ✅     |

### Pipeline monitoring

| Endpoint                  | Method | Purpose                   | Permission      | Status |
| ------------------------- | ------ | ------------------------- | --------------- | ------ |
| `/pipeline`               | GET    | Board across requirements | `pipeline:view` | ✅     |
| `/pipeline/:id`           | GET    | Single entry              | `pipeline:view` | ✅     |
| `/pipeline/:id/stage`     | PATCH  | Move stage                | `pipeline:move` | ✅     |
| `/pipeline/:id/notes`     | POST   | Add note                  | `pipeline:move` | ✅     |
| `/pipeline/:id/screening` | POST   | Record screening          | `pipeline:move` | ✅     |
| `/pipeline/:id/backup`    | POST   | Mark backup               | `pipeline:move` | ✅     |

### Supporting reads

| Endpoint                                               | Purpose             | Permission                      | Status |
| ------------------------------------------------------ | ------------------- | ------------------------------- | ------ |
| `/analytics/recruiter/dashboard`                       | Operational metrics | `analytics:read`                | ✅     |
| `/candidates`, `/interviews`, `/offers`, `/placements` | Flow monitoring     | respective `:view`              | ✅     |
| `/compliance/evaluate` (POST)                          | Compliance decision | `compliance:view` / `:override` | ✅     |
| `/documents/:id/validate`                              | Document validation | `document:validate`             | ✅     |

---

## 3. Requested modules with **no backend support** — excluded from the UI

The Phase 2 brief listed these as _potential_. The audit found no implementing module; a
repository-wide search for `sla|escalat|workload|capacity` matched **only the support ticket
service**, which is a different domain (Phase 5).

| Requested module              | Backend reality                                                    | Decision                                          |
| ----------------------------- | ------------------------------------------------------------------ | ------------------------------------------------- |
| **SLA Tracking**              | No SLA entity, no due/breach fields on requirements or submissions | ❌ Exclude                                        |
| **Escalation Queue**          | Escalation exists only on support _tickets_                        | ❌ Exclude (belongs to Phase 5)                   |
| **Workload Distribution**     | No capacity/allocation model; only `assignedRecruiterId`           | ⚠️ Derive read-only from assignment counts        |
| **Resource Allocation**       | No allocation endpoints                                            | ❌ Exclude                                        |
| **Team Performance**          | No per-recruiter metrics endpoint                                  | ⚠️ Derive read-only from submissions/requirements |
| **Daily Operational Metrics** | Only the shared recruiter dashboard aggregate                      | ⚠️ Reuse `/analytics/recruiter/dashboard`         |

Deriving workload and team performance client-side from `assignedRecruiterId` + submission counts
is honest and useful, but it is **aggregation over a page of results, not a server-side metric** —
it must be labelled as such, and moved server-side when an endpoint exists.

---

## 4. Information architecture (Step 2)

Navigation, grounded strictly in verified capabilities:

```
Operations
├── Dashboard              /operations/dashboard      analytics:read
├── Review queue           /operations/reviews        submission:review     ← the core
├── Assignments            /operations/assignments    requirement:assign
├── Pipeline               /operations/pipeline       pipeline:view
└── Workload  (derived)    /operations/workload       requirement:view
```

**Workflow mapping — recruiter → operations:**

```
Recruiter submits ──▶ PENDING_RM_APPROVAL ──▶ [Operations decides]
                                               ├─ approve         → RM_APPROVED   → AM submits to client
                                               ├─ request changes → RM_CHANGES_REQUESTED → back to recruiter
                                               └─ reject          → REJECTED
```

Operations is the **quality gate between the recruiter and the client.** That is the portal's
reason to exist, and the review queue is its home screen.

### Component reuse — no new primitives required

| Need                               | Existing component                                                            |
| ---------------------------------- | ----------------------------------------------------------------------------- |
| List screens                       | `DataTable`, `DataToolbar`, `PageHeader`                                      |
| Approve / reject / request-changes | `Dialog` + `FormField` + `Textarea` (notes)                                   |
| States                             | `AsyncContent`, `Loading*`, `EmptyState`, `ErrorState`, `BackendPendingState` |
| Permissions                        | `Can`, `RouteGuard`                                                           |
| Metrics                            | `Card` tiles (as used by Admin dashboard)                                     |
| Export                             | `downloadCsv`                                                                 |
| Search / filter                    | `matchesSearch`, toolbar filters                                              |
| Navigation                         | `PORTALS` registry + portal-aware `Sidebar` (built in Phase 1)                |

Only genuinely new piece anticipated: a **`TimelineList`** for `/submissions/:id/timeline` — a
vertical state-change history. Worth adding to the shared library, since Candidate and Account
Manager portals will both need it.

Adding the portal itself is one `PORTALS` entry plus `apps/operations/` — the Phase 1 registry work
means no shell changes.

---

## 5. RBAC notes

`RESOURCE_MANAGER` = all recruiter permissions **plus** `requirement:assign`, `submission:review`,
`submission:approve`, `candidate:read_sensitive`, `document:read_sensitive`, `document:validate`,
`compliance:override`, `analytics:read`.

It deliberately **lacks** `submission:client_submit` — submitting to the client is the Account
Manager's step (Phase 4). The UI must not offer it.

Frontend `ROLE_PERMISSIONS[RESOURCE_MANAGER]` was seeded in Phase 1 with a conservative subset;
Step 3 should widen it to match the nine additions above.

---

## 6. Status

- **Step 1 (backend audit)** — complete, verified live.
- **Step 2 (information architecture)** — complete.
- **Step 3 (implementation)** — not started.

### Milestone plan for Step 3

1. Contracts + services: add `domainStatus` / `assignedRecruiterId`; `operations.services.ts`.
2. Portal registration + navigation + route group.
3. **Review queue** + approve/reject/request-changes dialogs + timeline. _(highest value)_
4. Assignments (assign recruiter, lifecycle actions).
5. Pipeline monitoring (read-mostly view over the existing board).
6. Dashboard + derived workload.
7. Live validation and completion report.
