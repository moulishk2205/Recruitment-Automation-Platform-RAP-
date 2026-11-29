# RAP Database — Entity Relationship Diagrams

Logical relationships (Mermaid). **Foreign keys are application-enforced** — these links are
indexed scalar columns, not DB `FOREIGN KEY` constraints (see [SCHEMA.md](SCHEMA.md)).
Cardinality shown as: `||` one · `o{` zero-or-many · `o|` zero-or-one.

> GitHub, VS Code (Mermaid preview), and most Markdown viewers render these automatically.

## Diagram 1 — Core recruiting flow

```mermaid
erDiagram
  User ||--o{ Requirement : "owns / recruits"
  User ||--o{ Candidate : "owns"
  Account ||--o{ Requirement : "has"
  Account ||--o{ AccountContact : "has"
  Vendor ||--o{ Requirement : "supplies"
  Vendor ||--o{ Candidate : "supplies"
  Requirement ||--o{ Candidate : "scopes"
  Requirement ||--o{ PipelineEntry : "board"
  Candidate ||--o{ PipelineEntry : "appears in"
  Requirement ||--o{ Submission : "for"
  Candidate ||--o{ Submission : "of"
  PipelineEntry ||--o{ Submission : "yields"
  Requirement ||--o{ Interview : "for"
  Candidate ||--o{ Interview : "of"
  Submission ||--o{ Interview : "leads to"
  Requirement ||--o{ Offer : "for"
  Candidate ||--o{ Offer : "to"
  Submission ||--o{ Offer : "results in"
  Offer ||--o| Placement : "becomes"
  User ||--o{ Document : "uploads"
  Candidate ||--o{ Document : "owns (polymorphic)"

  Requirement {
    string id PK
    string reference UK "RQ-YY-NNNNNNN"
    string title
    string status
    string priority
    string accountId FK
    string assignedRecruiterId FK
    string vendorId FK
  }
  Candidate {
    string id PK
    string requirementId FK "scoping link"
    string email
    string status
    string workAuthorization
    string source "primary source"
    string sourceUrl "page where found"
    datetime sourcedAt
    json provenance "per-source entries"
    string vendorId FK
    string ownerId FK
  }
  PipelineEntry {
    string id PK
    string candidateId FK
    string requirementId FK
    string stage
    string _uc "unique(candidateId,requirementId)"
  }
  Submission {
    string id PK
    string reference UK
    string candidateId FK
    string requirementId FK
    string pipelineEntryId FK
    string status
  }
  Interview {
    string id PK
    string candidateId FK
    string requirementId FK
    string submissionId FK
    datetime scheduledAt
    string status
  }
  Offer {
    string id PK
    string reference UK
    string candidateId FK
    string requirementId FK
    string submissionId FK
    string status
  }
  Placement {
    string id PK
    string offerId FK "unique"
    string candidateId FK
    string requirementId FK
    string status
  }
  Account {
    string id PK
    string name
    string status
    string ownerId FK
    string slaPolicyId FK
  }
  AccountContact {
    string id PK
    string accountId FK
    string email
  }
  Vendor {
    string id PK
    string name
    boolean ncaSigned
    boolean rateConfirmed
    boolean isH1BSponsor
    boolean h1bVerified
  }
  Document {
    string id PK
    string ownerType
    string ownerId FK
    string type
    string uploadedById FK
  }
  User {
    string id PK
    string email UK
    string_array roles
    string status
  }
```

## Diagram 2 — Supporting domains (billing, support, ops, notifications, AI)

```mermaid
erDiagram
  User ||--o| RecruiterProfile : "has"
  User ||--o| EmployerProfile : "has"
  User ||--o| NotificationPreference : "has"
  User ||--o{ Notification : "receives"
  Notification ||--o{ DeliveryRecord : "delivered via"
  User ||--o{ ScheduledReminder : "for"
  User ||--o{ AuditLog : "acts in"
  User ||--o{ Message : "sends"
  Candidate ||--o{ Message : "thread"
  Subscription ||--o{ Invoice : "billed as"
  Placement ||--o{ Invoice : "billed for"
  SlaPolicy ||--o{ SlaBreach : "tracked by"
  SlaPolicy ||--o{ Account : "governs"
  User ||--o{ SlaBreach : "owns"
  User ||--o{ Escalation : "raises"
  Team ||--o{ TeamMember : "has"
  User ||--o{ TeamMember : "member of"
  User ||--o{ Ticket : "requests"
  User ||--o{ KbArticle : "authors"
  PromptTemplate ||--o{ PromptVersion : "versioned as"
  PromptVersion ||--o{ AiJob : "used by"
  Requirement ||--o{ AISourcingJob : "sourced by"
  Requirement ||--o{ SourcingRequest : "requested via"
  AiJob ||--o{ SourcingRequest : "backs"

  User {
    string id PK
    string email UK
  }
  Notification {
    string id PK
    string userId FK
    boolean read
  }
  NotificationPreference {
    string userId PK
    boolean inApp
    boolean email
    boolean sms
  }
  DeliveryRecord {
    string id PK
    string notificationId FK
    string channel
    string idempotencyKey
  }
  ScheduledReminder {
    string id PK
    string userId FK
    datetime dueAt
    boolean delivered
  }
  AuditLog {
    string id PK
    string actorId FK
    string action
    datetime timestamp
  }
  Message {
    string id PK
    string candidateId FK
    string fromUserId FK
    string fromRole
  }
  Invoice {
    string id PK
    string number UK
    string subscriptionId FK
    string placementId FK
    string status
  }
  Subscription {
    string id PK
    string organizationId
    string plan
    string status
  }
  SlaPolicy {
    string id PK
    string entityType
    int targetHours
  }
  SlaBreach {
    string id PK
    string policyId FK
    string ownerId FK
    string status
  }
  Escalation {
    string id PK
    string raisedBy FK
    string assignedTo FK
    string status
  }
  Team {
    string id PK
    string managerId FK
  }
  TeamMember {
    string teamId PK
    string userId PK
  }
  Ticket {
    string id PK
    string reference UK
    string requesterId FK
    string assigneeId FK
  }
  KbArticle {
    string id PK
    string slug UK
    string authorId FK
  }
  AiJob {
    string id PK
    string agent
    string promptVersionId FK
    string status
  }
  PromptTemplate {
    string id PK
    string agent
  }
  PromptVersion {
    string id PK
    string templateId FK
    int version
  }
  AISourcingJob {
    string id PK
    string requirementId FK
    string status
  }
  SourcingRequest {
    string id PK
    string requirementId FK
    string aiJobRef FK
    string status
  }
```

## Standalone tables (no strong relationships)

- **ExportJob** — async export records (type/format/status/filters); referenced only by
  correlation, not FK.
- **MasterDataItem** — static reference lists keyed by `[category, code]`.

## Relationship reference (parent → child via column)

| Parent | Child | Link column(s) | Card. |
|--------|-------|----------------|-------|
| User | Requirement | `ownerId`, `assignedRecruiterId`, `employerId` | 1→N |
| User | Candidate | `ownerId` | 1→N |
| User | RecruiterProfile / EmployerProfile | `userId` (unique) | 1→0..1 |
| User | NotificationPreference | `userId` (PK) | 1→0..1 |
| User | Notification / ScheduledReminder / AuditLog / Message | `userId` / `actorId` / `fromUserId` | 1→N |
| User | Ticket | `requesterId`, `assigneeId` | 1→N |
| User | Escalation | `raisedBy`, `assignedTo` | 1→N |
| User | TeamMember | `userId` | 1→N |
| User | KbArticle | `authorId` | 1→N |
| User | Document | `uploadedById` | 1→N |
| Account | Requirement | `accountId` | 1→N |
| Account | AccountContact | `accountId` | 1→N |
| Vendor | Requirement / Candidate | `vendorId` | 1→N |
| Requirement | Candidate | `requirementId` | 1→N |
| Requirement | PipelineEntry / Submission / Interview / Offer | `requirementId` | 1→N |
| Requirement | AISourcingJob / SourcingRequest | `requirementId` | 1→N |
| Candidate | PipelineEntry / Submission / Interview / Offer / Message / Document | `candidateId` / `ownerId` | 1→N |
| PipelineEntry | Submission | `pipelineEntryId` | 1→N |
| Submission | Interview / Offer | `submissionId` | 1→N |
| Offer | Placement | `offerId` (unique) | 1→0..1 |
| Placement | Invoice | `placementId` | 1→N |
| Subscription | Invoice | `subscriptionId` | 1→N |
| Notification | DeliveryRecord | `notificationId` | 1→N |
| SlaPolicy | SlaBreach | `policyId` | 1→N |
| SlaPolicy | Account | `slaPolicyId` | 1→N |
| Team | TeamMember | `teamId` | 1→N |
| PromptTemplate | PromptVersion | `templateId` | 1→N |
| PromptVersion | AiJob | `promptVersionId` | 1→N |
| AiJob | SourcingRequest | `aiJobRef` | 1→N |
