import { z } from "zod";

/**
 * Core recruitment entities.
 *
 * These mirror the DTOs the NestJS domain services will expose. Screens are
 * built against these types today; connecting the endpoints later changes the
 * service bodies only.
 */

export const employmentTypeSchema = z.enum(["W2", "C2C", "TEMP_1099", "FULL_TIME", "CONTRACT"]);
export type EmploymentType = z.infer<typeof employmentTypeSchema>;

export const prioritySchema = z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]);
export type Priority = z.infer<typeof prioritySchema>;

/**
 * Mirrors the backend `RequirementStatus` enum exactly
 * (`packages/shared/src/enums/state.enums.ts`).
 *
 * Kept in lockstep deliberately: a requirement moved to ASSIGNED or ACCEPTED by
 * the assign/accept endpoints would fail to parse if this list drifted, and the
 * filter dropdown would send values the backend rejects with a 400.
 */
export const requirementStatusSchema = z.enum([
  "DRAFT",
  "OPEN",
  "ASSIGNED",
  "ACCEPTED",
  "SOURCING",
  "SHORTLISTED",
  "ON_HOLD",
  "CLOSED",
  "CANCELLED",
]);
export type RequirementStatus = z.infer<typeof requirementStatusSchema>;

export const requirementSchema = z.object({
  id: z.string(),
  reference: z.string(),
  title: z.string(),
  clientName: z.string(),
  location: z.string(),
  remote: z.boolean(),
  employmentType: employmentTypeSchema,
  status: requirementStatusSchema,
  priority: prioritySchema,
  openings: z.number().int().positive(),
  submittedCount: z.number().int().nonnegative(),
  minExperienceYears: z.number().nonnegative().nullable(),
  skills: z.array(z.string()),
  rateMin: z.number().nullable(),
  rateMax: z.number().nullable(),
  currency: z.string().default("USD"),
  createdAt: z.string().datetime(),
  targetCloseDate: z.string().datetime().nullable(),
  ownerName: z.string().nullable(),
  /** Real requirement state machine; `status` is the simplified label. */
  domainStatus: z.string().optional(),
  /** Empty string means unassigned — Operations assigns via POST /requirements/:id/assign. */
  assignedRecruiterId: z.string().nullable().optional(),
});
export type Requirement = z.infer<typeof requirementSchema>;

export const workAuthorizationSchema = z.enum([
  "CITIZEN",
  "PERMANENT_RESIDENT",
  "H1B",
  "H4_EAD",
  "OPT",
  "CPT",
  "TN",
  "OTHER",
]);
export type WorkAuthorization = z.infer<typeof workAuthorizationSchema>;

/**
 * Source identifiers the UI has a label for. Shared verbatim with the agents
 * service and the backend `CandidateSource` enum — do not rename.
 *
 * HACKER_NEWS, GITHUB and EMAIL_INBOX are the automated sourcing channels.
 * Résumés a recruiter downloads from Monster or Dice by hand and drops into
 * the inbox keep MONSTER / DICE; RAP itself never visits those sites.
 *
 * WEB is a public page a recruiter pasted into "Add from URL" — a personal
 * site, a portfolio, a résumé PDF. RAP reads that one page, politely, because
 * a person asked it to.
 */
export const KNOWN_CANDIDATE_SOURCES = [
  "LINKEDIN",
  "DICE",
  "MONSTER",
  "INTERNAL",
  "REFERRAL",
  "DIRECT",
  "HACKER_NEWS",
  "GITHUB",
  "EMAIL_INBOX",
  "WEB",
] as const;
export type KnownCandidateSource = (typeof KNOWN_CANDIDATE_SOURCES)[number];

/**
 * Any source string. Known identifiers keep their literal type for
 * autocompletion; `string & {}` admits the rest without collapsing the union.
 */
export type CandidateSource = KnownCandidateSource | (string & {});

export function isKnownCandidateSource(value: string): value is KnownCandidateSource {
  return (KNOWN_CANDIDATE_SOURCES as readonly string[]).includes(value);
}

/**
 * Tolerant on purpose. The list endpoints are parsed as one array, so a strict
 * enum here meant a single candidate from a source the backend learned about
 * first would fail the whole Candidates screen. Unknown values parse and are
 * labelled by `sourceLabel()`'s fallback instead.
 */
export const candidateSourceSchema: z.ZodType<CandidateSource> = z.union([
  z.enum(KNOWN_CANDIDATE_SOURCES),
  z.string(),
]);

/** How RAP obtained a provenance record (`provenance[].method`). */
export const KNOWN_PROVENANCE_METHODS = [
  "PUBLIC_PAGE",
  "OFFICIAL_API",
  "EMAIL_ATTACHMENT",
  "MANUAL_UPLOAD",
  "INTERNAL_DB",
] as const;
export type KnownProvenanceMethod = (typeof KNOWN_PROVENANCE_METHODS)[number];
export type ProvenanceMethod = KnownProvenanceMethod | (string & {});

export function isKnownProvenanceMethod(value: string): value is KnownProvenanceMethod {
  return (KNOWN_PROVENANCE_METHODS as readonly string[]).includes(value);
}

/** Tolerant for the same reason as `candidateSourceSchema`. */
export const provenanceMethodSchema: z.ZodType<ProvenanceMethod> = z.union([
  z.enum(KNOWN_PROVENANCE_METHODS),
  z.string(),
]);

/**
 * The page a candidate was found on, rendered as an outbound link.
 *
 * Only http(s) survives. Anything else — a `javascript:` URL, a bare path, a
 * malformed string — becomes `null`, so a bad value is dropped instead of
 * reaching an `href`, and instead of failing the parse of the whole list.
 * Absent (older API responses) also reads as `null`.
 */
const sourceUrlSchema = z
  .string()
  .nullish()
  .transform((value) => {
    if (!value) return null;
    try {
      const { protocol } = new URL(value);
      return protocol === "https:" || protocol === "http:" ? value : null;
    } catch {
      return null;
    }
  });

/**
 * ISO-8601 instant. `offset: true` because provenance is stored as JSON exactly
 * as the agents wrote it, and Python's `isoformat()` emits `+00:00`, not `Z`.
 */
const instantSchema = z.string().datetime({ offset: true });

/**
 * One contributing source for a candidate, after cross-source dedupe merged
 * the same person found in several places.
 */
export const provenanceEntrySchema = z.object({
  source: candidateSourceSchema,
  /** Id on that platform: HN comment id, GitHub login, or file sha256 prefix. */
  sourceCandidateId: z.string(),
  /** Exact page the candidate was found on; `null` for files. */
  sourceUrl: sourceUrlSchema,
  retrievedAt: instantSchema,
  method: provenanceMethodSchema,
  /** Short human-readable note on what was read, e.g. the HN thread title. */
  evidence: z.string(),
});
export type ProvenanceEntry = z.infer<typeof provenanceEntrySchema>;

export const candidateSchema = z.object({
  id: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  email: z.string().email(),
  phone: z.string().nullable(),
  headline: z.string().nullable(),
  location: z.string().nullable(),
  avatarUrl: z.string().url().nullable(),
  status: z.enum(["NEW", "IN_PROGRESS", "SHORTLISTED", "REJECTED"]),
  /** 0–100 confidence from the AI matching engine. */
  matchScore: z.number().min(0).max(100).nullable(),
  experienceYears: z.number().nonnegative().nullable(),
  skills: z.array(z.string()),
  workAuthorization: workAuthorizationSchema.nullable(),
  noticePeriodDays: z.number().int().nonnegative().nullable(),
  /** Primary source — the first provenance entry. */
  source: candidateSourceSchema.nullable(),
  /**
   * Provenance fields. Optional on the wire so responses from a backend that
   * predates them still parse; always present (null / []) after parsing.
   */
  sourceUrl: sourceUrlSchema,
  sourcedAt: instantSchema.nullish().transform((value) => value ?? null),
  /** One entry per contributing source. Empty for manually created candidates. */
  provenance: z
    .array(provenanceEntrySchema)
    .nullish()
    .transform((value) => value ?? []),
  /**
   * The requirement this candidate was sourced or added against. The backend
   * has always sent it; it was stripped here because the schema did not list
   * it, which left the candidate page unable to say what the person is being
   * considered for.
   */
  requirementId: z
    .string()
    .nullish()
    .transform((value) => value ?? null),
  updatedAt: z.string().datetime(),
});
export type Candidate = z.infer<typeof candidateSchema>;
export type CandidateStatus = Candidate["status"];

/* ===========================================================================
 * Add from URL — `POST /requirements/:reqId/candidates/import-urls`
 *
 * The recruiter pastes links to public pages (a personal site, a portfolio, a
 * résumé PDF). The agents service reads each page once, honouring robots.txt,
 * and the backend stores whoever it finds exactly as a sourcing run would.
 * =========================================================================== */

/** Most URLs one import accepts. The backend rejects a longer list with a 400. */
export const MAX_IMPORT_URLS = 5;

/**
 * Sites RAP never fetches, matched with their subdomains.
 *
 * Their terms forbid automated access, so the agents service skips them with
 * `BLOCKED_DOMAIN` before any request is made. The UI uses this list only to
 * warn before submitting; the server's answer is the one that counts.
 */
export const IMPORT_BLOCKED_DOMAINS = [
  "linkedin.com",
  "monster.com",
  "dice.com",
  "indeed.com",
  "glassdoor.com",
  "ziprecruiter.com",
  "careerbuilder.com",
] as const;

/**
 * The blocked domain a hostname belongs to, or `null`.
 * `www.linkedin.com` and `uk.linkedin.com` both resolve to `linkedin.com`;
 * `notlinkedin.com` does not.
 */
export function blockedImportDomain(hostname: string): string | null {
  const host = hostname.trim().toLowerCase().replace(/\.+$/, "");
  return (
    IMPORT_BLOCKED_DOMAINS.find((domain) => host === domain || host.endsWith(`.${domain}`)) ?? null
  );
}

/** Why the agents service skipped a URL. Shared verbatim with the agents service. */
export const KNOWN_URL_SKIP_CODES = [
  "BLOCKED_DOMAIN",
  "ROBOTS_DISALLOWED",
  "FETCH_FAILED",
  "UNSUPPORTED_TYPE",
  "NOT_A_CANDIDATE",
  "PARSE_FAILED",
] as const;
export type KnownUrlSkipCode = (typeof KNOWN_URL_SKIP_CODES)[number];
export type UrlSkipCode = KnownUrlSkipCode | (string & {});

export function isKnownUrlSkipCode(value: string): value is KnownUrlSkipCode {
  return (KNOWN_URL_SKIP_CODES as readonly string[]).includes(value);
}

/** Tolerant, like `candidateSourceSchema`: a new code must not fail the whole result. */
export const urlSkipCodeSchema: z.ZodType<UrlSkipCode> = z.union([
  z.enum(KNOWN_URL_SKIP_CODES),
  z.string(),
]);

export const skippedUrlSchema = z.object({
  url: z.string(),
  code: urlSkipCodeSchema,
  /** The service's own explanation; may be empty. */
  reason: z
    .string()
    .nullish()
    .transform((value) => value ?? ""),
});
export type SkippedUrl = z.infer<typeof skippedUrlSchema>;

export const importUrlsResultSchema = z.object({
  /** Candidates written for this requirement (created + updated). */
  imported: z.number().int().nonnegative(),
  /** New candidate records. */
  created: z.number().int().nonnegative(),
  /** Existing candidates the import matched and refreshed. */
  updated: z.number().int().nonnegative(),
  skipped: z.array(skippedUrlSchema).default([]),
});
export type ImportUrlsResult = z.infer<typeof importUrlsResultSchema>;

export const pipelineStageSchema = z.enum([
  "SOURCED",
  "SCREENING",
  "SUBMITTED",
  "INTERVIEW",
  "OFFER",
  "PLACED",
]);
export type PipelineStage = z.infer<typeof pipelineStageSchema>;

export const pipelineCardSchema = z.object({
  id: z.string(),
  candidateId: z.string(),
  candidateName: z.string(),
  requirementTitle: z.string(),
  stage: pipelineStageSchema,
  matchScore: z.number().min(0).max(100).nullable(),
  updatedAt: z.string().datetime(),
});
export type PipelineCard = z.infer<typeof pipelineCardSchema>;

export const submissionSchema = z.object({
  id: z.string(),
  candidateName: z.string(),
  requirementTitle: z.string(),
  clientName: z.string(),
  status: z.enum(["SUBMITTED", "CLIENT_REVIEW", "INTERVIEW", "REJECTED", "OFFERED", "PLACED"]),
  submittedRate: z.number().nullable(),
  currency: z.string().default("USD"),
  submittedAt: z.string().datetime(),
  submittedBy: z.string().nullable(),
  /**
   * The real workflow state machine (`SubmissionStatus`). `status` above is the
   * simplified recruiter-facing label. Operations keys off THIS field —
   * the review queue is `domainStatus === "PENDING_RM_APPROVAL"`.
   */
  domainStatus: z.string().optional(),
  reference: z.string().optional(),
  candidateId: z.string().optional(),
  requirementId: z.string().optional(),
});
export type Submission = z.infer<typeof submissionSchema>;

export const interviewSchema = z.object({
  id: z.string(),
  candidateName: z.string(),
  requirementTitle: z.string(),
  clientName: z.string(),
  round: z.number().int().positive(),
  mode: z.enum(["PHONE", "VIDEO", "ONSITE"]),
  status: z.enum(["SCHEDULED", "CONFIRMED", "COMPLETED", "CANCELLED", "NO_SHOW"]),
  scheduledAt: z.string().datetime(),
  durationMinutes: z.number().int().positive(),
  interviewers: z.array(z.string()),
  meetingUrl: z.string().url().nullable(),
});
export type Interview = z.infer<typeof interviewSchema>;

/** Standard list envelope used by every paginated collection endpoint. */
export function paginatedSchema<T extends z.ZodTypeAny>(item: T) {
  return z.object({
    items: z.array(item),
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    pageSize: z.number().int().positive(),
  });
}

/**
 * Query parameters accepted by the list endpoints.
 *
 * Only fields the backend actually declares on its DTOs are sent; anything else
 * is silently stripped by NestJS (`whitelist: true`), which would look like a
 * filter that does nothing. `search` is deliberately absent — no list endpoint
 * implements it yet, so it is applied client-side. See docs/10-backend-integration.md.
 */
export interface ListParams {
  status?: string;
  page?: number;
  pageSize?: number;
}

/** `GET /requirements` — status, priority, assignedRecruiterId. */
export interface RequirementListParams extends ListParams {
  priority?: string;
  assignedRecruiterId?: string;
}

/**
 * `GET /candidates` and `GET /requirements/:reqId/candidates`.
 *
 * Both endpoints take the same DTO (`ListCandidatesQueryDto`, which extends
 * `PaginationQueryDto`), verified against the backend source. `search`,
 * `sortBy` and `sortOrder` are inherited from the pagination DTO and are
 * honoured by `CandidateService.listForRequirement` — an earlier comment here
 * claimed no endpoint implemented search, which was true of an older backend
 * and is no longer.
 */
export interface CandidateListParams extends ListParams {
  workAuthorization?: string;
  source?: string;
  skill?: string;
  minExperienceYears?: number;
  /** Free-text, matched server-side. */
  search?: string;
  sortBy?: string;
  sortOrder?: "ASC" | "DESC";
}
