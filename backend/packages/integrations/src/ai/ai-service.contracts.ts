/**
 * Typed request/response contracts for the external FastAPI AI service (RAP §10).
 * AI outputs are RECOMMENDATIONS — versioned and auditable — never direct
 * irreversible mutations. Human authorization is required before candidate-facing
 * first outreach.
 */

export interface AiResultMeta {
  /** Model/version that produced the result, for auditability. */
  model: string;
  version: string;
  generatedAt: string;
  correlationId?: string;
}


/**
 * Inline requirement context sent alongside `requirementId`.
 *
 * The AI service holds no database and cannot resolve an id into a requirement,
 * so an id-only call returns `CONTEXT_REQUIRED` (422). Supplying the context
 * inline keeps it to one round trip and avoids a circular AI -> backend
 * dependency. Every field is optional: callers send what they have.
 *
 * `endClientName` is intentionally absent — it is masked by business rule 10
 * and is irrelevant to sourcing or scoring.
 */
export interface RequirementContext {
  id?: string;
  reference?: string;
  title?: string;
  clientName?: string;
  location?: string;
  remote?: boolean;
  employmentType?: string;
  priority?: string;
  openings?: number;
  minExperienceYears?: number | null;
  skills?: string[];
  rateMin?: number | null;
  rateMax?: number | null;
  currency?: string;
  description?: string | null;
  workAuthorizationsAllowed?: string[];
  taxTermsAllowed?: string[];
}

/** Inline candidate context sent alongside `candidateIds`. */
export interface CandidateContext {
  id?: string;
  fullName?: string;
  email?: string;
  phone?: string;
  location?: string;
  headline?: string;
  totalExperienceYears?: number | null;
  currentCompany?: string;
  currentDesignation?: string;
  noticePeriod?: string;
  expectedSalary?: number | null;
  salaryCurrency?: string;
  skills?: string[];
  education?: string[];
  certifications?: string[];
  /** Raw resume text, when the backend has already extracted it. */
  resumeText?: string;
  /** Where RAP first found this person (talent-pool matches keep their provenance). */
  originalSource?: string;
  sourceUrl?: string;
}

export interface ParseRequirementInput {
  rawText: string;
  requirementId?: string;
}
export interface ParseRequirementResult {
  title?: string;
  skills: string[];
  minExperienceYears?: number;
  workAuthorizations?: string[];
  taxTerms?: string[];
  /*
   * Optional additions used to pre-fill the recruiter's requirement form from a
   * pasted JD. Null/empty when the JD does not state them; values are as
   * extracted (no hourly/annual conversion, no enum mapping).
   */
  maxExperienceYears?: number | null;
  location?: string | null;
  /** e.g. "Remote", "Hybrid", "On-site". */
  workMode?: string | null;
  /** e.g. "Full-time", "Contract", "W2". */
  employmentType?: string | null;
  mandatorySkills?: string[];
  preferredSkills?: string[];
  education?: string[];
  certifications?: string[];
  salaryMin?: number | null;
  salaryMax?: number | null;
  currency?: string | null;
  meta: AiResultMeta;
}

export interface ParseResumeInput {
  documentRef: string;
  candidateId?: string;
  /**
   * Extracted document text. `documentRef` points into backend object storage,
   * which the AI service cannot read, so the text must travel with the request.
   */
  rawText?: string;
}
export interface ParseResumeResult {
  skills: string[];
  experienceYears?: number;
  summary?: string;
  meta: AiResultMeta;
}

export interface MatchCandidatesInput {
  requirementId: string;
  candidateIds: string[];
  /** Inline context — required in practice; see RequirementContext. */
  requirement?: RequirementContext;
  candidates?: CandidateContext[];
}
export interface CandidateMatchScore {
  candidateId: string;
  /** 0–100 recommendation confidence. */
  score: number;
  rationale?: string;
}
export interface MatchCandidatesResult {
  matches: CandidateMatchScore[];
  meta: AiResultMeta;
}

export interface EnrichCandidateInput {
  profileUrl?: string;
  candidateId?: string;
  candidate?: CandidateContext;
}
export interface EnrichCandidateResult {
  skills?: string[];
  headline?: string;
  location?: string;
  meta: AiResultMeta;
}

export interface GenerateBooleanSearchInput {
  requirementId: string;
  requirement?: RequirementContext;
}
export interface GenerateBooleanSearchResult {
  query: string;
  meta: AiResultMeta;
}

export interface EvaluateComplianceRiskInput {
  candidateId: string;
  requirementId: string;
  requirement?: RequirementContext;
  candidate?: CandidateContext;
}
export interface EvaluateComplianceRiskResult {
  /** Advisory risk score; the deterministic engine remains authoritative. */
  riskScore: number;
  factors: string[];
  meta: AiResultMeta;
}

export interface GenerateCommunicationDraftInput {
  context: Record<string, unknown>;
  channel: 'EMAIL' | 'SMS';
}
export interface GenerateCommunicationDraftResult {
  subject?: string;
  body: string;
  meta: AiResultMeta;
}

export interface GenerateAnalyticsInsightInput {
  payload: Record<string, unknown>;
}
export interface GenerateAnalyticsInsightResult {
  insights: string[];
  meta: AiResultMeta;
}


// ---------------------------------------------------------------------------
// Recruiter intelligence (AI service extension endpoints)
// ---------------------------------------------------------------------------

/** A candidate as the Copilot is allowed to reason over. */
export interface CopilotCandidate {
  candidateId: string;
  fullName?: string;
  rank?: number;
  matchScore?: number;
  complianceScore?: number;
  compliancePassed?: boolean;
  matchedSkills?: string[];
  missingSkills?: string[];
  totalExperience?: number;
  currentCompany?: string;
  location?: string;
  pipelineStage?: string;
  lastContactedAt?: string;
  responded?: boolean;
  rejectionReason?: string;
}

/**
 * Everything the Copilot may use. It has no database, so an answer can only
 * reference candidates supplied here — which is what prevents it inventing one.
 */
export interface CopilotContext {
  requirementId?: string;
  requirementTitle?: string;
  requiredSkills?: string[];
  openings?: number;
  candidates: CopilotCandidate[];
}

export interface CopilotQueryInput {
  question: string;
  context: CopilotContext;
}

export interface CopilotQueryResult {
  answer: string;
  intent: string;
  /** Ids the answer cites, so the UI can link to real records. */
  referencedCandidateIds: string[];
  grounded: boolean;
  meta: AiResultMeta;
}

export interface InterviewFeedbackInput {
  interviewer?: string;
  roundName?: string;
  rating?: number;
  technicalRating?: number;
  communicationRating?: number;
  comments?: string;
  recommendation?: string;
}

export interface AnalyzeInterviewInput {
  candidateId?: string;
  requirementId?: string;
  feedback: InterviewFeedbackInput[];
}

export interface AnalyzeInterviewResult {
  summary: string;
  strengths: string[];
  concerns: string[];
  technicalSummary?: string;
  behaviouralSummary?: string;
  followUpQuestions: string[];
  /** PROCEED | PROCEED_WITH_RESERVATIONS | DO_NOT_PROCEED | INSUFFICIENT_DATA */
  recommendation: string;
  confidence: number;
  averageRating?: number;
  panelSize: number;
  /** Feedback withheld for referencing a protected characteristic. */
  flaggedForReview: string[];
  meta: AiResultMeta;
}

// ---------------------------------------------------------------------------
// Recruiter-supplied candidates: public web pages and resume files
// ---------------------------------------------------------------------------

/**
 * Pages a recruiter asked RAP to import for a requirement.
 *
 * The agents service fetches each page politely (robots.txt honoured, honest
 * User-Agent, low rate, no login) and never fetches the blocked job boards.
 */
export interface ImportUrlsInput {
  requirementId: string;
  /** The same context a sourcing run sends, so imports are scored alike. */
  requirement: RequirementContext;
  /** 1..5 http(s) URLs. */
  urls: string[];
}

/**
 * Why one URL produced no candidate. `code` is one of BLOCKED_DOMAIN,
 * ROBOTS_DISALLOWED, FETCH_FAILED, UNSUPPORTED_TYPE, NOT_A_CANDIDATE or
 * PARSE_FAILED; it stays a string so a code added later still reaches the UI.
 */
export interface ImportUrlSkip {
  url: string;
  code: string;
  reason: string;
}

export interface ImportUrlsResult {
  requirementId: string;
  /**
   * Same entry shape a sourcing run reports (`_serialise_orchestration`), with
   * `source` WEB and `method` PUBLIC_PAGE provenance. Left untyped here: the
   * sourcing service owns that shape and reads it defensively.
   */
  rankedCandidates: unknown[];
  skipped: ImportUrlSkip[];
  meta?: Record<string, unknown>;
}

/** Resume-inbox subfolder: `email/`, `monster/`, `dice/`, or the root for `other`. */
export type ResumeInboxSource = 'email' | 'monster' | 'dice' | 'other';

export interface ResumeUploadFile {
  fileName: string;
  content: Uint8Array;
  contentType?: string;
}

export interface UploadResumesInput {
  source: ResumeInboxSource;
  files: ResumeUploadFile[];
}

export interface ResumeInboxFileRef {
  fileName: string;
  sha256: string;
}

export interface UploadResumesResult {
  saved: ResumeInboxFileRef[];
  /** Already in the inbox (same sha256); not written again. */
  duplicates: ResumeInboxFileRef[];
  rejected: { fileName: string; reason: string }[];
}

/** The typed client domain services call through (never from controllers). */
export interface AiServiceClient {
  readonly configured: boolean;
  parseRequirement(input: ParseRequirementInput): Promise<ParseRequirementResult>;
  parseResume(input: ParseResumeInput): Promise<ParseResumeResult>;
  matchCandidates(input: MatchCandidatesInput): Promise<MatchCandidatesResult>;
  enrichCandidate(input: EnrichCandidateInput): Promise<EnrichCandidateResult>;
  generateBooleanSearch(input: GenerateBooleanSearchInput): Promise<GenerateBooleanSearchResult>;
  evaluateComplianceRisk(input: EvaluateComplianceRiskInput): Promise<EvaluateComplianceRiskResult>;
  generateCommunicationDraft(
    input: GenerateCommunicationDraftInput,
  ): Promise<GenerateCommunicationDraftResult>;
  generateAnalyticsInsight(
    input: GenerateAnalyticsInsightInput,
  ): Promise<GenerateAnalyticsInsightResult>;
  copilotQuery(input: CopilotQueryInput): Promise<CopilotQueryResult>;
  analyzeInterview(input: AnalyzeInterviewInput): Promise<AnalyzeInterviewResult>;
  /** Fetch and parse recruiter-supplied public pages. Not retried. */
  importUrls(input: ImportUrlsInput): Promise<ImportUrlsResult>;
  /** Drop resume files into the agents service's resume inbox. Not retried. */
  uploadResumes(input: UploadResumesInput): Promise<UploadResumesResult>;
}

export const AI_SERVICE_CLIENT = Symbol('AI_SERVICE_CLIENT');
