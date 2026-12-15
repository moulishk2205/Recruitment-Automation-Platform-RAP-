import type { Candidate, Requirement, WorkAuthorization } from "@/lib/api/contracts/recruitment";

/**
 * Fit checks: what can be verified about a candidate against a requirement.
 *
 * This is deliberately NOT an explanation of the AI match score. The score
 * comes from the matching engine, which weighs things this module cannot see.
 * What this module does is lay the candidate's recorded facts beside the
 * requirement's asks, so a recruiter can see at a glance what is confirmed and
 * what is simply unknown, and decide where to look before opening a profile.
 *
 * Three rules keep it honest:
 *   1. Absent data is "not listed" / "not found", never a failure. A GitHub
 *      profile lists one primary language; Django missing from it proves
 *      nothing about whether the person knows Django.
 *   2. Skills compare case-insensitively after trimming, exactly as the
 *      backend's recruiter-intelligence service does, so the two never
 *      disagree about which skills are missing.
 *   3. Location is shown as a fact. Only an exact city match is called out;
 *      anything subtler (metro areas, same state) is the matching engine's
 *      job, and a crude second opinion here would contradict it.
 */

export type ExperienceState = "met" | "below" | "unknown" | "not-required";

export interface CandidateFit {
  skills: {
    required: readonly string[];
    /** Required skills the candidate lists, in the requirement's order. */
    listed: readonly string[];
    /** Required skills the candidate does not list. Unknown, not lacking. */
    notListed: readonly string[];
  };
  experience: {
    state: ExperienceState;
    years: number | null;
    required: number | null;
  };
  location: {
    candidate: string | null;
    required: string;
    remote: boolean;
    /** True when the candidate's city is the requirement's city. */
    sameCity: boolean;
  };
  workAuthorization: WorkAuthorization | null;
}

const normalise = (value: string) => value.trim().toLowerCase();

/** The city part of "Austin, TX" or "Austin TX 78701". */
function cityOf(location: string): string {
  return normalise(location.split(",")[0] ?? location);
}

export function assessFit(candidate: Candidate, requirement: Requirement): CandidateFit {
  const held = new Set(candidate.skills.map(normalise));
  const listed: string[] = [];
  const notListed: string[] = [];
  for (const skill of requirement.skills) {
    (held.has(normalise(skill)) ? listed : notListed).push(skill);
  }

  const required = requirement.minExperienceYears;
  const years = candidate.experienceYears;
  const experienceState: ExperienceState =
    required === null || required === 0
      ? years === null
        ? "not-required"
        : "met"
      : years === null
        ? "unknown"
        : years >= required
          ? "met"
          : "below";

  const requiredCity = cityOf(requirement.location);
  const sameCity =
    candidate.location !== null &&
    requiredCity.length > 0 &&
    cityOf(candidate.location) === requiredCity;

  return {
    skills: { required: requirement.skills, listed, notListed },
    experience: { state: experienceState, years, required },
    location: {
      candidate: candidate.location,
      required: requirement.location,
      remote: requirement.remote,
      sameCity,
    },
    workAuthorization: candidate.workAuthorization,
  };
}

/**
 * Which facts are missing for every candidate in a list.
 *
 * A column that reads "—" on every row is not information, it is fifteen
 * copies of one sentence. Facts that no candidate has are reported once, above
 * the table, and their columns are dropped.
 */
export function coverage(candidates: readonly Candidate[]) {
  const total = candidates.length;
  const count = (has: (c: Candidate) => boolean) => candidates.filter(has).length;
  return {
    total,
    experience: count((c) => c.experienceYears !== null),
    workAuthorization: count((c) => c.workAuthorization !== null),
    location: count((c) => c.location !== null),
  };
}
