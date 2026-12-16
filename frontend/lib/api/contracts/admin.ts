import { z } from "zod";

import { roleSchema } from "@/lib/auth/types";

/**
 * Administrator portal contracts.
 *
 * Mirrors `services/admin/**` DTOs. Verified against live responses from
 * `/users`, `/admin/audit-logs`, `/admin/billing/*` and `/admin/master-data`.
 */

export const userStatusSchema = z.enum(["ACTIVE", "INACTIVE", "SUSPENDED", "PENDING"]);
export type UserStatus = z.infer<typeof userStatusSchema>;

/** `AdminUserView` — the auth user plus administrative metadata. */
export const adminUserSchema = z.object({
  id: z.string(),
  email: z.string().email(),
  firstName: z.string(),
  lastName: z.string(),
  avatarUrl: z.string().url().nullable(),
  roles: z.array(roleSchema),
  permissions: z.array(z.string()),
  organizationId: z.string().nullable(),
  jobTitle: z.string().nullable(),
  mfaEnabled: z.boolean(),
  // `status` is a plain string on the backend view; kept permissive so an added
  // state cannot break the whole list, but narrowed for display.
  status: z.string(),
  phone: z.string().nullable(),
  lastLoginAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type AdminUser = z.infer<typeof adminUserSchema>;

/** `GET /admin/audit-logs` */
export const auditLogSchema = z.object({
  id: z.string(),
  timestamp: z.string().datetime(),
  correlationId: z.string().nullable().optional(),
  ip: z.string().nullable().optional(),
  actorId: z.string().nullable().optional(),
  actorRoles: z.array(z.string()).default([]),
  action: z.string(),
  /**
   * Omitted entirely on routine events (e.g. AUTH_TOKEN_REFRESH) — the backend
   * only sets it where an outcome was evaluated. Absence therefore means "not
   * flagged as a failure", not "unknown", so it defaults to true rather than
   * failing the whole page.
   */
  success: z.boolean().default(true),
  resourceType: z.string().nullable().optional(),
  resourceId: z.string().nullable().optional(),
  message: z.string().nullable().optional(),
});
export type AuditLog = z.infer<typeof auditLogSchema>;

/** `GET /admin/billing/invoices` — permissive: only the fields the UI renders. */
export const invoiceSchema = z
  .object({
    id: z.string(),
    number: z.string().nullable().optional(),
    organizationId: z.string().nullable().optional(),
    clientName: z.string().nullable().optional(),
    status: z.string(),
    amount: z.number().nullable().optional(),
    total: z.number().nullable().optional(),
    currency: z.string().default("USD"),
    issuedAt: z.string().nullable().optional(),
    dueAt: z.string().nullable().optional(),
  })
  .passthrough();
export type Invoice = z.infer<typeof invoiceSchema>;

export const subscriptionSchema = z
  .object({
    id: z.string(),
    organizationId: z.string().nullable().optional(),
    plan: z.string().nullable().optional(),
    status: z.string(),
    seats: z.number().nullable().optional(),
    currentPeriodEnd: z.string().nullable().optional(),
  })
  .passthrough();
export type Subscription = z.infer<typeof subscriptionSchema>;

/** `GET /admin/master-data` — reference lists keyed by domain. */
export const masterDataSchema = z.record(z.string(), z.unknown());
export type MasterData = z.infer<typeof masterDataSchema>;

/** `POST /users` — mirrors CreateUserDto (password min 12). */
export const createUserSchema = z.object({
  email: z.string().min(1, "Enter an email").email("Enter a valid email address"),
  password: z.string().min(12, "Use at least 12 characters"),
  firstName: z.string().min(1, "Enter a first name"),
  lastName: z.string().min(1, "Enter a last name"),
  roles: z.array(roleSchema).min(1, "Assign at least one role"),
  jobTitle: z.string().optional(),
});
export type CreateUserValues = z.infer<typeof createUserSchema>;

/** `PATCH /users/:id` — mirrors UpdateUserDto. */
export const updateUserSchema = z.object({
  firstName: z.string().min(1, "Enter a first name"),
  lastName: z.string().min(1, "Enter a last name"),
  jobTitle: z.string().optional(),
  phone: z.string().optional(),
});
export type UpdateUserValues = z.infer<typeof updateUserSchema>;

/** `PUT /users/:id/roles` — mirrors AssignRolesDto (min 1). */
export const assignRolesSchema = z.object({
  roles: z.array(roleSchema).min(1, "Assign at least one role"),
});
export type AssignRolesValues = z.infer<typeof assignRolesSchema>;

export interface AdminUserListParams {
  role?: string;
  status?: string;
  page?: number;
}

/**
 * `GET /admin/submission-history` — client submissions imported from the
 * vendor-wise "Client Submission Report" workbooks. Management only
 * (submission_history:view). `null` always means "the sheet did not record it".
 */
export const submissionHistoryRecordSchema = z.object({
  id: z.string(),
  sourceFile: z.string(),
  sourceSheet: z.string(),
  sourceRow: z.number(),
  serialNo: z.number().nullable(),
  submittedOn: z.string().nullable(),
  dateRaw: z.string().nullable(),
  dateIssue: z.string().nullable(),
  vendor: z.string(),
  clientRaw: z.string().nullable(),
  client: z.string().nullable(),
  intermediary: z.string().nullable(),
  jobTitle: z.string(),
  roleFamily: z.string(),
  seniority: z.string(),
  locationRaw: z.string().nullable(),
  city: z.string().nullable(),
  state: z.string().nullable(),
  region: z.string().nullable(),
  country: z.string().nullable(),
  workMode: z.string(),
  consultantName: z.string().nullable(),
  rateRaw: z.string().nullable(),
  rateAmount: z.number().nullable(),
  taxTerm: z.string().nullable(),
  feedbackRaw: z.string().nullable(),
  outcome: z.string(),
  recruiterName: z.string().nullable(),
});
export type SubmissionHistoryRecord = z.infer<typeof submissionHistoryRecordSchema>;

export const submissionHistorySchema = z.object({
  records: z.array(submissionHistoryRecordSchema),
  total: z.number(),
  lastImportedAt: z.string().nullable(),
});
export type SubmissionHistory = z.infer<typeof submissionHistorySchema>;

/** `GET /admin/submission-history/status` */
export const rdbStatusSchema = z.object({
  configured: z.boolean(),
  unlockMinutes: z.number(),
});
export type RdbStatus = z.infer<typeof rdbStatusSchema>;

/** `POST /admin/submission-history/unlock` — a short pass bound to the signed-in user. */
export const rdbPassSchema = z.object({
  accessToken: z.string(),
  expiresAt: z.string(),
});
export type RdbPass = z.infer<typeof rdbPassSchema>;
