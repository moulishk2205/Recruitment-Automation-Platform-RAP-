# RAP Database — Schema Reference

36 models across 9 domains. Source of truth: [`../prisma/schema.prisma`](../prisma/schema.prisma).
Plain SQL equivalent: [`../sql/rap-database-schema.sql`](../sql/rap-database-schema.sql).
Diagrams: [ERD.md](ERD.md).

## Conventions (apply to every table)

- **PK:** `id String @id @default(uuid())` unless noted. Exceptions: `NotificationPreference`
  (PK = `userId`), `TeamMember` (composite PK `[teamId, userId]`).
- **Foreign keys are application-enforced.** Links like `Candidate.requirementId` are plain
  **indexed scalar columns**, not DB `FOREIGN KEY` constraints. Integrity + status
  transitions live in the backend service layer. (Rationale: order-independent
  migrations/seeds; add `@relation` constraints later if DB-level enforcement is wanted.)
- **Enums → `String`.** Status/role/type columns are strings (allowed values listed per
  table below). No PostgreSQL `ENUM` types are created.
- **Value objects → `Json`.** Nested structures (references, timelines, line items, …).
- **Lists → native arrays** (`String[]`).
- **Timestamps:** `createdAt` (`@default(now())`) and `updatedAt` (`@updatedAt`) on mutable
  tables. Business date fields that are display/logical values are ISO `String`
  (e.g. `startDate`, `workAuthExpiry`); true event times are `DateTime`.
- **No** triggers, stored procedures, or extensions.

---

## 1. Identity & access

### User  — root actor for every role
Key columns: `email` (**unique**), `passwordHash`, `firstName`, `lastName`,
`roles String[]`, `permissions String[]`, `status` (default `ACTIVE`), `organizationId?`,
`jobTitle?`, `avatarUrl?`, `phone?`, `mfaEnabled`, `lastLoginAt?`, soft-delete `deletedAt?`.
Indexes: `status`, `organizationId`, `lastLoginAt`.
`roles` values: `SUPER_ADMIN, ADMIN, RECRUITER, RESOURCE_MANAGER, ACCOUNT_MANAGER,
RECRUITING_MANAGER, SUPPORT, EMPLOYER, CANDIDATE, AUDITOR`. `status`: `ACTIVE, INACTIVE,
SUSPENDED`.

### RecruiterProfile  — extra profile for RECRUITER users
`userId` (**unique** → User), `displayName`, `email`, `phone?`, `timeZone?`,
`specializations String[]`, `weeklyTarget Int`.

### EmployerProfile  — company profile for EMPLOYER users
`userId` (**unique** → User), `organizationId`, `companyName`, `website?`, `industry?`,
`location?`, `about?`, `primaryContactName?`, `contactEmail?`, `contactPhone?`, `logoUrl?`.
Index: `organizationId`.

---

## 2. Accounts / clients

### Account  — a client company RAP recruits for
`name`, `industry?`, `status` (default `PROSPECT`), `ownerId?` (→ User, account manager),
`ownerName?`, `contractStartDate?`, `contractEndDate?`, `slaPolicyId?` (→ SlaPolicy).
Indexes: `status`, `ownerId`. `status`: `PROSPECT, ACTIVE, DORMANT, CHURNED`.

### AccountContact  — a contact person at an account
`accountId` (→ Account), `name`, `title?`, `email`, `phone?`. Index: `accountId`.

---

## 3. Requirements & candidates (the requirement-centric core)

### Requirement  — an open role (the REQ_ID `RQ-YY-NNNNNNN`)
`reference` (**unique**, e.g. `RQ-26-0000001`), `title`, `clientName`, `endClientName?`,
`endClientVisible`, `location`, `remote`, `employmentType`, `status`, `priority`,
`openings`, `submittedCount`, `minExperienceYears?`, `skills String[]`, `rateMin?`,
`rateMax?`, `currency` (default `USD`), `description?`, `workAuthorizationsAllowed String[]`,
`taxTermsAllowed String[]`, `accountId?` (→ Account), `employerId?` (→ User),
`vendorId?` (→ Vendor), `ownerId?` (→ User), `ownerName?`, `assignedRecruiterId?` (→ User),
`targetCloseDate?`, soft-delete `deletedAt?`.
Indexes: `status`, `priority`, `assignedRecruiterId`, `accountId`, `clientName`, `createdAt`.
`status`: `DRAFT, OPEN, ASSIGNED, SOURCING, SHORTLISTED, SUBMITTED, INTERVIEW, CLOSED, ON_HOLD`.
`priority`: `LOW, MEDIUM, HIGH, CRITICAL`. `employmentType`: `C2C, W2, FULL_TIME, CONTRACT,
CONTRACT_TO_HIRE`.

### Candidate  — a candidate, scoped to a requirement (workflow v2)
`requirementId?` (→ Requirement — the scoping link), `firstName`, `lastName`, `email`,
`phone?`, `headline?`, `location?`, `timeZone?`, `avatarUrl?`, `status` (default `NEW`),
`matchScore?`, `experienceYears?`, `skills String[]`, `workAuthorization?`,
`workAuthExpiry?` (ISO string), `noticePeriodDays?`, `source?`, `linkedin?`,
`sourceUrl?`, `sourcedAt DateTime?`, `provenance Json` (default `[]`), `onProject`,
`lastProjectEndDate?`, `relocation`, `travelPercent?`, `references Json` (default `[]`),
`resumeCleaned`, `vendorId?` (→ Vendor), `ssnLast4?` *(PII — encrypt at rest)*,
`consentGiven`, `communicationPreferences Json` (default `{}`), `ownerId?` (→ User),
soft-delete `deletedAt?`.
Indexes: `requirementId`, `status`, `email`, `updatedAt`.
`status`: `NEW, IN_PROGRESS, SHORTLISTED, SUBMITTED, INTERVIEW, OFFER, PLACED, REJECTED,
ON_HOLD`. `workAuthorization`: `US_CITIZEN, GREEN_CARD, H1B, F1_OPT, TN, EAD, OTHER`.
`source` (primary source): `DICE, MONSTER, LINKEDIN, REFERRAL, INTERNAL, DIRECT,
HACKER_NEWS, GITHUB, EMAIL_INBOX` (manual Dice/Monster downloads are `DICE`/`MONSTER`).
`linkedin` holds **linkedin.com URLs only** — never a URL from another site.
`sourceUrl` = the exact page the person was found on (HN comment
`https://news.ycombinator.com/item?id=<id>`, GitHub profile `html_url`); `NULL` for files.
`sourcedAt` = when RAP retrieved it from the primary source.
`provenance` = one entry per contributing source after cross-source dedupe:
`[{ source, sourceCandidateId, sourceUrl, retrievedAt, method, evidence }]`, where
`sourceCandidateId` is the id on that platform (HN comment id, GitHub login, file
sha256[:16]), `retrievedAt` is ISO-8601 UTC, `method` is one of `PUBLIC_PAGE,
OFFICIAL_API, EMAIL_ATTACHMENT, MANUAL_UPLOAD, INTERNAL_DB`, and `evidence` is a short
human-readable note. `(source, sourceCandidateId)` and `sourceUrl` are identity keys for
sourcing dedup within a requirement (alongside email / phone / linkedin).
`references` = `[{ name, company, title, phone, email, level }]`;
`communicationPreferences` = `{ email: boolean, sms: boolean }`.

### Document  — a file attached to any owner (polymorphic)
`ownerType` + `ownerId` (polymorphic link, e.g. Candidate/Requirement), `type`, `status`,
`fileName`, `storageKey`, `sensitive`, `expiresAt?` (ISO string), `uploadedById?` (→ User).
Indexes: `[ownerType, ownerId]`, `status`. `type`: `RESUME, NCA, RATE_CONFIRMATION,
WORK_AUTH, ID, OFFER_LETTER, OTHER`.

---

## 4. Recruiter workflow (pipeline → submission → interview → offer → placement)

### PipelineEntry  — a candidate on a requirement's board
`candidateId` (→ Candidate), `candidateName`, `requirementId` (→ Requirement),
`requirementTitle`, `stage`, `isBackup`, `matchScore?`, `recruiterId?` (→ User),
`screeningPassed?`, `notes Json` (default `[]`).
**Unique:** `[candidateId, requirementId]` (a candidate appears once per requirement).
Indexes: `[requirementId, stage]`, `recruiterId`.

### Submission  — a candidate submitted to a client
`reference` (**unique**, e.g. `SUB-2026-0001`), `candidateId`, `candidateName`,
`requirementId`, `requirementTitle`, `clientName`, `recruiterId?`, `recruiterName?`,
`status`, `primary`, `taxTerm?`, `submittedRate?`, `currency`, `pipelineEntryId?`
(→ PipelineEntry), `compliance Json?`, `rmDecisionById?`, `rmNotes?`, `amSubmittedById?`,
`timeline Json` (default `[]`). Indexes: `requirementId`, `candidateId`, `status`,
`createdAt`. `status`: `DRAFT, PENDING_RM_APPROVAL, RM_APPROVED, RM_REJECTED, SUBMITTED,
CLIENT_REVIEW, INTERVIEW, REJECTED, WITHDRAWN`.

### Interview  — a scheduled interview
`candidateId`, `candidateName`, `requirementId`, `requirementTitle`, `clientName`,
`submissionId?` (→ Submission), `round`, `mode`, `status`, `scheduledAt DateTime`,
`timeZone?`, `durationMinutes`, `interviewers String[]`, `meetingUrl?`, `recruiterId?`,
`feedback Json?`. Indexes: `scheduledAt`, `candidateId`, `requirementId`, `status`.
`mode`: `PHONE, VIDEO, ONSITE`. `status`: `SCHEDULED, CONFIRMED, COMPLETED, CANCELLED,
NO_SHOW, RESCHEDULED`.

### Offer  — an offer extended to a candidate
`reference` (**unique**), `candidateId`, `candidateName`, `requirementId`,
`requirementTitle`, `clientName`, `submissionId?`, `pipelineEntryId?`, `status`,
`billRate?`, `payRate?`, `currency`, `startDate?` (ISO string), `location?`, `taxTerm?`,
`createdById?`, `decidedById?`, `decisionNote?`. Indexes: `candidateId`, `requirementId`,
`status`. `status`: `DRAFT, EXTENDED, ACCEPTED, DECLINED, RESCINDED`.

### Placement  — a confirmed, working placement
`offerId` (**unique** → Offer), `candidateId`, `candidateName`, `requirementId`,
`requirementTitle`, `clientName`, `status`, `startDate` (ISO string), `endDate?`,
`billRate?`, `currency`, `nextFollowUpAt?`, `followUps Json` (default `[]`),
`recruiterId?`. Indexes: `candidateId`, `requirementId`, `status`. `status`: `ACTIVE,
COMPLETED, TERMINATED, ON_HOLD`.

---

## 5. Messaging

### Message  — candidate ↔ recruiter thread
`candidateId` (→ Candidate), `fromUserId?` (→ User), `fromRole`, `body`,
`readByCounterparty`. Index: `candidateId`. `fromRole`: `CANDIDATE, RECRUITER`.

---

## 6. Notifications

### Notification  — an in-app notification for a user
`userId` (→ User), `type`, `title`, `message`, `read`, `data Json?`.
Index: `[userId, read]`.

### NotificationPreference  — per-user channel prefs  *(PK = `userId`)*
`inApp` (default true), `email` (default true), `sms` (default false).

### DeliveryRecord  — outbound delivery attempt (email/SMS)
`notificationId`, `channel`, `status`, `idempotencyKey`, `attempts`, `providerMessageId?`.
Index: `idempotencyKey`. `channel`: `IN_APP, EMAIL, SMS`.

### ScheduledReminder  — a future reminder to deliver
`userId`, `type`, `title`, `message`, `data Json?`, `dueAt DateTime`, `delivered`.
Index: `[delivered, dueAt]`.

---

## 7. Audit

### AuditLog  — immutable action log
`action`, `actorId?` (→ User), `actorRoles String[]`, `targetType?`, `targetId?`,
`success`, `metadata Json?`, `correlationId?`, `ip?`, `timestamp`.
Indexes: `timestamp`, `actorId`, `action`, `[targetType, targetId]`, `correlationId`.

---

## 8. Billing

### Invoice
`number` (**unique**, e.g. `INV-2026-0001`), `organizationId`, `subscriptionId?`
(→ Subscription), `placementId?` (→ Placement), `status` (default `DRAFT`), `currency`,
`amount Float`, `lineItems Json` (default `[]`), `issueDate DateTime`, `dueDate DateTime`,
`paidAt DateTime?`. Indexes: `organizationId`, `status`. `status`: `DRAFT, SENT, PAID,
OVERDUE, VOID`. `lineItems` = `[{ description, quantity, unitAmount, amount }]`.

### Subscription
`organizationId`, `plan`, `status`, `seats Int`, `pricePerSeat Float`, `currency`,
`renewsAt DateTime`. Index: `organizationId`. `plan`: `STARTER, GROWTH, ENTERPRISE`.
`status`: `ACTIVE, PAST_DUE, CANCELLED`.

---

## 9. Compliance & master data

### Vendor  — prime/sub vendor with compliance facts
`name`, `ncaSigned`, `ncaSignedAt DateTime?`, `rateConfirmed`, `rateConfirmedAt DateTime?`,
`isH1BSponsor`, `h1bVerified`. (Backs submission compliance rules: NCA signed, rate
confirmed, verified H1B sponsorship.)

### MasterDataItem  — static reference lists (skills, locations, …)
`category`, `code`, `label`, `metadata Json?`. **Unique:** `[category, code]`.
Index: `category`. *(Often served from constants by the backend; table provided for teams
that prefer DB-driven master data.)*

---

## 10. Support

### Ticket
`reference` (**unique**, e.g. `TKT-2026-0001`), `subject`, `description`, `status`,
`priority`, `requesterId?` (→ User), `assigneeId?` (→ User), `resolution?`,
`comments Json` (default `[]`). Indexes: `status`, `priority`, `assigneeId`.
`status`: `OPEN, ASSIGNED, IN_PROGRESS, RESOLVED, CLOSED`. `priority`: `LOW, MEDIUM, HIGH,
URGENT`.

### KbArticle  — knowledge-base article
`slug` (**unique**), `title`, `category`, `body`, `tags String[]`, `published`,
`authorId?` (→ User). Indexes: `category`, `published`.

---

## 11. Operations: SLA, escalation, teams

### SlaPolicy  — a target time for a status transition
`name`, `entityType`, `fromStatus`, `toStatus`, `targetHours Int`, `warnAtPercent Int`,
`severity`, `active`. `entityType`: `REQUIREMENT, SUBMISSION, INTERVIEW, TICKET`.

### SlaBreach  — a recorded/at-risk breach of a policy
`policyId` (→ SlaPolicy), `policyName`, `entityType`, `entityId`, `entityLabel`,
`ownerId?` (→ User), `ownerName?`, `dueAt DateTime`, `breachedAt DateTime?`, `status`,
`elapsedHours Float`, `targetHours Int`. Indexes: `[status, dueAt]`, `ownerId`.
`status`: `AT_RISK, BREACHED, RESOLVED`.

### Escalation
`reason`, `entityType`, `entityId`, `raisedBy` (→ User), `raisedAt`, `assignedTo?`
(→ User), `severity`, `status` (default `OPEN`), `resolvedAt?`, `resolution?`.
Index: `status`. `status`: `OPEN, IN_PROGRESS, RESOLVED`.

### Team
`name`, `managerId` (→ User).

### TeamMember  *(composite PK `[teamId, userId]`)*
`teamId` (→ Team), `userId` (→ User), `addedAt`. Index: `userId`.

---

## 12. AI: jobs, prompts, sourcing

### AiJob  — a generic async AI job
`agent`, `status`, `entityType?`, `entityId?`, `promptVersionId?` (→ PromptVersion),
`attempts`, `maxAttempts`, `inputHash`, `output Json?`, `error?`, `tokensIn?`, `tokensOut?`,
`costEstimate?`, `queuedAt DateTime`, `startedAt DateTime?`, `finishedAt DateTime?`,
`latencyMs?`, `correlationId`. Indexes: `[status, queuedAt]`, `agent`,
`[entityType, entityId]`, `correlationId`. `status`: `QUEUED, RUNNING, SUCCEEDED, FAILED,
CANCELLED`.

### PromptTemplate  — a named prompt for an agent
`agent`, `name`.

### PromptVersion  — a versioned prompt body
`templateId` (→ PromptTemplate), `version Int`, `body`. Index: `templateId`.

### AISourcingJob  — per-requirement AI sourcing run (workflow v2)
`requirementId` (→ Requirement), `reqId`, `status`, `currentStep`, `dispatched`,
`totalProfilesFound`, `profilesProcessed`, `candidateIds String[]`, `errorLog?`,
`createdBy?`, `startedAt DateTime`, `completedAt DateTime?`. Indexes: `requirementId`,
`status`. `status`: `PENDING, RUNNING, COMPLETED, FAILED`.

### SourcingRequest  — recruiter-initiated source request (legacy §5F)
`requirementId` (→ Requirement), `sources String[]`, `booleanQuery?`, `note?`, `status`,
`aiJobRef?` (→ AiJob), `requestedById?`. Indexes: `requirementId`, `status`.
`status`: `REQUESTED, IN_PROGRESS, COMPLETED, FAILED`.

---

## 13. Exports

### ExportJob  — an async data export (CSV/XLSX/PDF)
`type`, `format`, `status`, `filters Json?`, `output Json?`, `downloadUrl?`, `error?`,
`expiresAt DateTime?`, `finishedAt DateTime?`. `format`: `CSV, XLSX, PDF`. `status`:
`QUEUED, RUNNING, READY, FAILED, EXPIRED`.

---

## Unique constraints (quick reference)

| Table | Unique |
|-------|--------|
| User | `email` |
| RecruiterProfile / EmployerProfile | `userId` |
| Requirement | `reference` |
| Submission | `reference` |
| Offer | `reference` |
| Placement | `offerId` |
| Invoice | `number` |
| Ticket | `reference` |
| KbArticle | `slug` |
| MasterDataItem | `[category, code]` |
| PipelineEntry | `[candidateId, requirementId]` |
| NotificationPreference | `userId` (PK) |
| TeamMember | `[teamId, userId]` (PK) |

> Allowed enum-string values above reflect the backend's domain vocabularies. Because they
> are stored as `String`, the database will accept other values — validation is the
> application's responsibility.
