import { apiClient } from "@/lib/api/client";
import { dashboardSummarySchema, type DashboardSummary } from "@/lib/api/contracts/dashboard";

/**
 * Analytics / reporting endpoints.
 *
 * Each method is a thin, typed passthrough. While the backend is absent the
 * client itself raises `ServiceUnavailableError`, so nothing here needs to
 * simulate a response — and nothing here ever should.
 */
export const analyticsService = {
  /** GET /analytics/recruiter/dashboard */
  async getRecruiterDashboard(params?: { from?: string; to?: string }): Promise<DashboardSummary> {
    const data = await apiClient.get<unknown>("/analytics/recruiter/dashboard", {
      query: { from: params?.from, to: params?.to },
    });
    return dashboardSummarySchema.parse(data);
  },
};

/** Stable cache keys, colocated with the service that owns them. */
export const analyticsKeys = {
  all: ["analytics"] as const,
  recruiterDashboard: (params?: { from?: string; to?: string }) =>
    [...analyticsKeys.all, "recruiter-dashboard", params ?? {}] as const,
};
