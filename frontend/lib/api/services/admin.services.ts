import { z } from "zod";

import { apiClient } from "@/lib/api/client";
import {
  adminUserSchema,
  auditLogSchema,
  invoiceSchema,
  masterDataSchema,
  rdbPassSchema,
  rdbStatusSchema,
  submissionHistorySchema,
  subscriptionSchema,
  type AdminUser,
  type AdminUserListParams,
  type AssignRolesValues,
  type AuditLog,
  type CreateUserValues,
  type Invoice,
  type MasterData,
  type RdbPass,
  type RdbStatus,
  type SubmissionHistory,
  type Subscription,
  type UpdateUserValues,
} from "@/lib/api/contracts/admin";

/**
 * Administrator portal services.
 *
 * Same conventions as the recruiter services: typed passthrough, Zod-validated
 * response, only parameters the backend DTO declares. `ListUsersQueryDto`
 * accepts `role`, `status` and pagination — nothing else, so no `search` is
 * sent (NestJS would strip it silently).
 */

export const adminUsersService = {
  /** GET /users */
  async list(params?: AdminUserListParams): Promise<AdminUser[]> {
    const data = await apiClient.get<unknown>("/users", {
      query: { role: params?.role, status: params?.status, page: params?.page },
    });
    return z.array(adminUserSchema).parse(data);
  },

  /** GET /users/:id */
  async getById(id: string): Promise<AdminUser> {
    return adminUserSchema.parse(await apiClient.get<unknown>(`/users/${id}`));
  },

  /** POST /users */
  async create(values: CreateUserValues): Promise<AdminUser> {
    return adminUserSchema.parse(
      await apiClient.post<unknown>("/users", {
        email: values.email,
        password: values.password,
        firstName: values.firstName,
        lastName: values.lastName,
        roles: values.roles,
        jobTitle: values.jobTitle || undefined,
      }),
    );
  },

  /** PATCH /users/:id */
  async update(id: string, values: UpdateUserValues): Promise<AdminUser> {
    return adminUserSchema.parse(
      await apiClient.patch<unknown>(`/users/${id}`, {
        firstName: values.firstName,
        lastName: values.lastName,
        jobTitle: values.jobTitle || undefined,
        phone: values.phone || undefined,
      }),
    );
  },

  /** POST /users/:id/activate */
  async activate(id: string): Promise<void> {
    await apiClient.post<void>(`/users/${id}/activate`);
  },

  /** POST /users/:id/deactivate */
  async deactivate(id: string): Promise<void> {
    await apiClient.post<void>(`/users/${id}/deactivate`);
  },

  /** PUT /users/:id/roles — requires role:manage (SUPER_ADMIN). */
  async assignRoles(id: string, values: AssignRolesValues): Promise<void> {
    await apiClient.put<void>(`/users/${id}/roles`, { roles: values.roles });
  },
};

export const auditService = {
  /** GET /admin/audit-logs */
  async list(params?: { page?: number }): Promise<AuditLog[]> {
    const data = await apiClient.get<unknown>("/admin/audit-logs", {
      query: { page: params?.page },
    });
    return z.array(auditLogSchema).parse(data);
  },
};

export const billingService = {
  /** GET /admin/billing/invoices */
  async listInvoices(): Promise<Invoice[]> {
    return z.array(invoiceSchema).parse(await apiClient.get<unknown>("/admin/billing/invoices"));
  },

  /** GET /admin/billing/subscriptions */
  async listSubscriptions(): Promise<Subscription[]> {
    return z
      .array(subscriptionSchema)
      .parse(await apiClient.get<unknown>("/admin/billing/subscriptions"));
  },

  /** POST /admin/billing/invoices/:id/send */
  async sendInvoice(id: string): Promise<void> {
    await apiClient.post<void>(`/admin/billing/invoices/${id}/send`);
  },

  /** POST /admin/billing/invoices/:id/pay */
  async payInvoice(id: string): Promise<void> {
    await apiClient.post<void>(`/admin/billing/invoices/${id}/pay`);
  },

  /** POST /admin/billing/invoices/:id/void */
  async voidInvoice(id: string): Promise<void> {
    await apiClient.post<void>(`/admin/billing/invoices/${id}/void`);
  },
};

export const masterDataService = {
  /** GET /admin/master-data */
  async get(): Promise<MasterData> {
    return masterDataSchema.parse(await apiClient.get<unknown>("/admin/master-data"));
  },
};

/** Query keys, colocated with the services that own them. */
export const adminKeys = {
  users: (params?: AdminUserListParams) => ["admin", "users", params ?? {}] as const,
  user: (id: string) => ["admin", "users", id] as const,
  auditLogs: (params?: { page?: number }) => ["admin", "audit-logs", params ?? {}] as const,
  invoices: () => ["admin", "billing", "invoices"] as const,
  subscriptions: () => ["admin", "billing", "subscriptions"] as const,
  masterData: () => ["admin", "master-data"] as const,
  submissionHistory: () => ["admin", "submission-history"] as const,
  rdbStatus: () => ["admin", "submission-history", "status"] as const,
};

/**
 * Requirement Database (RDB): imported client-submission history for ADMIN /
 * SUPER_ADMIN. Reading it needs a second lock: the RDB passcode is exchanged for
 * a short pass, sent with every data request. The pass lives only in memory.
 */
export const RDB_ACCESS_HEADER = "x-rdb-access";

export const submissionHistoryService = {
  /** GET /admin/submission-history/status */
  async status(): Promise<RdbStatus> {
    return rdbStatusSchema.parse(await apiClient.get<unknown>("/admin/submission-history/status"));
  },

  /** POST /admin/submission-history/unlock */
  async unlock(passcode: string): Promise<RdbPass> {
    return rdbPassSchema.parse(
      await apiClient.post<unknown>("/admin/submission-history/unlock", { passcode }),
    );
  },

  /** GET /admin/submission-history — every record; the screen slices it locally. */
  async get(accessToken: string): Promise<SubmissionHistory> {
    return submissionHistorySchema.parse(
      await apiClient.get<unknown>("/admin/submission-history", {
        headers: { [RDB_ACCESS_HEADER]: accessToken },
      }),
    );
  },
};
