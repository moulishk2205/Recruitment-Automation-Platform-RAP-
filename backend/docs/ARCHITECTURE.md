# RAP Backend — Architecture Notes

## Scope & ownership
This repo is the **NestJS API/BFF only**. It defines typed contracts and adapter
interfaces for the database (Prisma/Postgres/Redis), the AI service (FastAPI), Temporal,
and external providers — but does not implement those. See `README.md` for the folder
layout (which must not be renamed).

## Request lifecycle
```
HTTP → CorrelationIdMiddleware (seeds RequestContext + x-request-id)
     → ThrottlerGuard (rate limit)
     → JwtAuthGuard (auth, unless @Public)
     → PermissionsGuard (@RequirePermissions) → RolesGuard (@RequireRoles)
     → ValidationPipe (DTO validation → field issues)
     → Controller (thin) → Application service (business rules) → Repository interface
     → PaginationHeaderInterceptor (PaginatedResult → bare array + X-Total-* headers)
     ↘ AllExceptionsFilter (renders FE-compatible error body on any throw)
```

## Frontend contract alignment (decisions)
The frontend already ships a typed client (`lib/api/client.ts` + services). Where the RAP
spec and that client differ, the **spec governs domain/architecture; the client governs the
wire contract** (we cannot edit the frontend and must integrate cleanly):

| Concern | Decision |
|---|---|
| Success body | **Raw DTOs**, no `{success,data,meta}` wrapper. Correlation via `x-request-id` header. |
| List body | **Bare arrays**; pagination in `X-Total-Count/X-Page/X-Page-Size/X-Total-Pages`. |
| Error body | Flat `{ statusCode, code, message, error, traceId, errors[] }`. |
| Enums | Rich domain state machines internally; DTO **mappers** project them onto the FE's narrower enums (`packages/shared/mappers`). DTOs may also carry the full domain value under an extra field (FE zod strips unknown keys). |
| Auth | JWT access (Bearer) + httpOnly **rotating refresh cookie**; `/auth/refresh` → `{accessToken, expiresIn}`. |

## State machines
Domain state is never an arbitrary string. Each entity declares legal transitions once
(`StateMachine` in `packages/shared`) and services call `assert(from, to)` before persisting.
Entities: Requirement, Pipeline, Submission, Interview, Document, Compliance.

## Security & audit
- RBAC via permissions (`<domain>:<action>`), resolved from roles in the JWT strategy.
- PII (SSN, contact, tax IDs) masked by default; unmasked only with `*:read_sensitive`.
- Every sensitive action/transition emits an audit event (framework in Phase 2).
- Redaction strips passwords/tokens/secrets/SSN/API keys from logs.

## Persistence strategy
Application services depend on **repository interfaces** (e.g. `CandidateRepository`) plus a
DI token. Two adapters implement each: an in-memory dev adapter (default) and a Prisma
adapter slot owned by the database repo (`PERSISTENCE_DRIVER=prisma`). No Prisma schema or
migrations are authored here.

## External integration rules
All outbound clients live in `packages/integrations` with timeout, retry, structured errors,
and correlation-id propagation. Domain services call them through typed application services —
never directly from controllers, and never a vendor SDK inside a domain service.
