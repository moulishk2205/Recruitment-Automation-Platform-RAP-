/** Recruiter profile (RAP §5C). Keyed by the owning user's id. */
export interface RecruiterProfile {
  id: string;
  userId: string;
  displayName: string;
  email: string;
  phone: string | null;
  timeZone: string | null;
  specializations: string[];
  /** Weekly submission target used in the performance view. */
  weeklyTarget: number;
  createdAt: string;
  updatedAt: string;
}

export interface RecruiterProfileRepository {
  findByUserId(userId: string): Promise<RecruiterProfile | null>;
  upsert(profile: RecruiterProfile): Promise<RecruiterProfile>;
}

export const RECRUITER_PROFILE_REPOSITORY = Symbol('RECRUITER_PROFILE_REPOSITORY');
