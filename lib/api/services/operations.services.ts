import { z } from "zod";

import { apiClient } from "@/lib/api/client";
import {
  escalationSchema,
  recruiterWorkloadSchema,
  slaBreachSchema,
  slaPolicySchema,
  teamSchema,
  type Escalation,
  type RecruiterWorkload,
  type SlaBreach,
  type SlaBreachListParams,
  type SlaPolicy,
  type Team,
} from "@/lib/api/contracts/operations";

/**
 * Operations Portal services.
 *
 * Same conventions as the recruiter/admin services: typed passthrough,
 * Zod-validated response, only parameters the backend DTO declares.
 */

export const operationsService = {
  /** GET /operations/sla-policies */
  async listSlaPolicies(): Promise<SlaPolicy[]> {
    return z.array(slaPolicySchema).parse(await apiClient.get<unknown>("/operations/sla-policies"));
  },

  /** GET /operations/sla-breaches */
  async listSlaBreaches(params?: SlaBreachListParams): Promise<SlaBreach[]> {
    const data = await apiClient.get<unknown>("/operations/sla-breaches", {
      query: { status: params?.status, severity: params?.severity },
    });
    return z.array(slaBreachSchema).parse(data);
  },

  /** GET /operations/workload — server-computed per recruiter. */
  async listWorkload(): Promise<RecruiterWorkload[]> {
    return z
      .array(recruiterWorkloadSchema)
      .parse(await apiClient.get<unknown>("/operations/workload"));
  },

  /** GET /operations/escalations */
  async listEscalations(): Promise<Escalation[]> {
    return z.array(escalationSchema).parse(await apiClient.get<unknown>("/operations/escalations"));
  },

  /** POST /operations/escalations/:id/acknowledge */
  async acknowledgeEscalation(id: string): Promise<void> {
    await apiClient.post<void>(`/operations/escalations/${id}/acknowledge`);
  },

  /** POST /operations/escalations/:id/resolve */
  async resolveEscalation(id: string, resolution: string): Promise<void> {
    await apiClient.post<void>(`/operations/escalations/${id}/resolve`, { resolution });
  },
};

export const teamsService = {
  /** GET /teams */
  async list(): Promise<Team[]> {
    return z.array(teamSchema).parse(await apiClient.get<unknown>("/teams"));
  },
};

/** Query keys, colocated with the services that own them. */
export const operationsKeys = {
  slaPolicies: () => ["operations", "sla-policies"] as const,
  slaBreaches: (params?: SlaBreachListParams) =>
    ["operations", "sla-breaches", params ?? {}] as const,
  workload: () => ["operations", "workload"] as const,
  escalations: () => ["operations", "escalations"] as const,
  teams: () => ["operations", "teams"] as const,
};
