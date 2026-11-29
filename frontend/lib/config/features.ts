/**
 * Feature flags.
 *
 * Used to isolate capabilities that depend on services which do not exist yet —
 * chiefly the AI/CrewAI layer. The rule: the surrounding workflow ships and
 * works today, and the flag only governs the *enhancement*. Nothing behind a
 * flag may be load-bearing for a recruiter completing their job.
 *
 * Flip a flag on only once the backing endpoint is live.
 */
export const features = {
  /**
   * Requirement agent: extract title/skills/seniority/rate from a pasted JD.
   *
   * LIVE. The New requirement form calls `POST /ai/requirements/parse` and
   * pre-fills from the result; the recruiter reviews before saving.
   */
  aiJdAnalysis: true,

  /**
   * Sourcing agent: search internal + authorized external sources and rank.
   *
   * LIVE. The recruiter workspace calls
   * `POST /sourcing/requirements/:id/start`, tracks the real AiJob, and renders
   * the run's actual state. Which external portals are reachable is a matter of
   * provider credentials, not this flag.
   */
  aiSourcing: true,

  /** Resume agent: parse an uploaded résumé into a candidate profile. */
  aiResumeParsing: false,

  /** Matching agent: explain *why* a candidate scored as they did. */
  aiMatchExplainability: false,
} as const;

export type FeatureFlag = keyof typeof features;
