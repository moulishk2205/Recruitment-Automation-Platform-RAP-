import { apiClient } from "@/lib/api/client";
import { talentPoolPersonSchema, type TalentPoolPerson } from "@/lib/api/contracts/talent-pool";

export const talentPoolKeys = {
  all: ["talent-pool"] as const,
};

export const talentPoolService = {
  /** GET /talent-pool: one entry per person, most recently found first. */
  async list(): Promise<TalentPoolPerson[]> {
    const data = await apiClient.get<unknown>("/talent-pool");
    return talentPoolPersonSchema.array().parse(data);
  },
};
