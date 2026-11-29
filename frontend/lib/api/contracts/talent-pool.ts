import { z } from "zod";

/**
 * GET /talent-pool: everyone RAP has found, one entry per person.
 *
 * Candidates are stored per requirement; the backend folds rows for the same
 * person (same real email, source page or LinkedIn) into one entry that lists
 * every requirement they match.
 */
export const talentPoolMatchSchema = z.object({
  candidateId: z.string(),
  requirementId: z.string(),
  reference: z.string(),
  title: z.string(),
  matchScore: z.number().nullable(),
  status: z.string(),
});
export type TalentPoolMatch = z.infer<typeof talentPoolMatchSchema>;

export const talentPoolPersonSchema = z.object({
  key: z.string(),
  candidateId: z.string(),
  candidateIds: z.array(z.string()),
  firstName: z.string(),
  lastName: z.string(),
  email: z.string().nullable(),
  headline: z.string().nullable(),
  location: z.string().nullable(),
  skills: z.array(z.string()),
  sources: z.array(z.string()),
  sourceUrl: z.string().nullable(),
  lastFoundAt: z.string(),
  matches: z.array(talentPoolMatchSchema),
});
export type TalentPoolPerson = z.infer<typeof talentPoolPersonSchema>;
