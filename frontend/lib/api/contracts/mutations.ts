import { z } from "zod";

/**
 * Write-side contracts.
 *
 * Each schema mirrors the backend DTO it posts to, so client-side validation
 * fails for the same reasons the server would. Kept separate from the read
 * contracts because request and response shapes are not symmetric.
 */

/** Comma/newline separated free text -> trimmed, de-duplicated string list. */
export const skillsFromText = (value: string): string[] => [
  ...new Set(
    value
      .split(/[,\n]/)
      .map((s) => s.trim())
      .filter(Boolean),
  ),
];

/** Optional number field backed by a text input ("" means "not provided"). */
const optionalNumber = (min = 0) =>
  z
    .union([z.literal(""), z.coerce.number().min(min)])
    .optional()
    .transform((v) => (v === "" || v === undefined ? undefined : Number(v)));

/* ---------------------------------------------------------------- Requirement */
/** POST /requirements — mirrors CreateRequirementDto. */
export const createRequirementSchema = z
  .object({
    title: z.string().min(3, "Enter a job title"),
    clientName: z.string().min(1, "Select or enter a client"),
    endClientName: z.string().optional(),
    location: z.string().min(1, "Enter a location"),
    remote: z.boolean().default(false),
    employmentType: z.enum(["W2", "C2C", "TEMP_1099", "FULL_TIME", "CONTRACT"], {
      errorMap: () => ({ message: "Select an employment type" }),
    }),
    priority: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).default("MEDIUM"),
    openings: z.coerce.number().int().min(1, "At least one opening"),
    minExperienceYears: optionalNumber(),
    skillsText: z.string().default(""),
    rateMin: optionalNumber(),
    rateMax: optionalNumber(),
    currency: z.string().default("USD"),
    description: z.string().optional(),
    targetCloseDate: z.string().optional(),
    hiringManager: z.string().optional(),
    openImmediately: z.boolean().default(true),
  })
  .refine((d) => d.rateMin === undefined || d.rateMax === undefined || d.rateMax >= d.rateMin, {
    message: "Max rate must be greater than min rate",
    path: ["rateMax"],
  });

export type CreateRequirementForm = z.input<typeof createRequirementSchema>;
export type CreateRequirementValues = z.output<typeof createRequirementSchema>;

/* ------------------------------------------------------------------ Candidate */
/** POST /candidates — mirrors CreateCandidateDto. */
export const createCandidateSchema = z.object({
  firstName: z.string().min(1, "Enter a first name"),
  lastName: z.string().min(1, "Enter a last name"),
  email: z.string().min(1, "Enter an email").email("Enter a valid email address"),
  phone: z.string().optional(),
  headline: z.string().optional(),
  location: z.string().optional(),
  skillsText: z.string().default(""),
  workAuthorization: z
    .enum(["CITIZEN", "PERMANENT_RESIDENT", "H1B", "H4_EAD", "OPT", "CPT", "TN", "OTHER"])
    .optional(),
  experienceYears: optionalNumber(),
  noticePeriodDays: optionalNumber(),
  source: z.enum(["LINKEDIN", "DICE", "MONSTER", "INTERNAL", "REFERRAL", "DIRECT"]).optional(),
});

export type CreateCandidateForm = z.input<typeof createCandidateSchema>;
export type CreateCandidateValues = z.output<typeof createCandidateSchema>;

/* ------------------------------------------------------------------ Interview */
/** POST /interviews/schedule — mirrors ScheduleInterviewDto. */
export const scheduleInterviewSchema = z.object({
  candidateId: z.string().min(1, "Select a candidate"),
  requirementId: z.string().min(1, "Select a requirement"),
  /** `datetime-local` value; converted to a UTC ISO instant on submit. */
  scheduledAtLocal: z.string().min(1, "Choose a date and time"),
  durationMinutes: z.coerce.number().int().min(5).max(480).default(45),
  mode: z.enum(["PHONE", "VIDEO", "ONSITE"]).default("VIDEO"),
  interviewersText: z.string().default(""),
  meetingUrl: z.union([z.literal(""), z.string().url("Enter a valid URL")]).optional(),
  round: z.coerce.number().int().min(1).default(1),
});

export type ScheduleInterviewForm = z.input<typeof scheduleInterviewSchema>;
export type ScheduleInterviewValues = z.output<typeof scheduleInterviewSchema>;

/* ----------------------------------------------------------------- Submission */
/** POST /submissions — mirrors CreateSubmissionDto. */
export const createSubmissionSchema = z.object({
  candidateId: z.string().min(1, "Select a candidate"),
  requirementId: z.string().min(1, "Select a requirement"),
  submittedRate: optionalNumber(),
  currency: z.string().default("USD"),
  taxTerm: z.enum(["W2", "C2C", "TEMP_1099", "FULL_TIME", "CONTRACT"]).optional(),
  primary: z.boolean().default(true),
});

export type CreateSubmissionForm = z.input<typeof createSubmissionSchema>;
export type CreateSubmissionValues = z.output<typeof createSubmissionSchema>;
