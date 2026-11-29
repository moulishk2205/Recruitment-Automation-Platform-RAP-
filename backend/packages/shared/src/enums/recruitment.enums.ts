/**
 * Recruitment domain vocabulary (visa, tax terms, sourcing, engagement types).
 * Values reflect the US IT staffing domain described in the BRD.
 */

/** Engagement / employment type. Aligned with the frontend contract. */
export enum EmploymentType {
  W2 = 'W2',
  C2C = 'C2C',
  TEMP_1099 = 'TEMP_1099',
  FULL_TIME = 'FULL_TIME',
  CONTRACT = 'CONTRACT',
}

/** Tax term used for compliance eligibility rules (BRD §6.1 Tax Term Rules). */
export enum TaxTerm {
  W2 = 'W2',
  C2C = 'C2C',
  TEMP_1099 = 'TEMP_1099',
}

/**
 * Work authorization / visa category (superset domain enum).
 * Mapped to the narrower frontend set via the DTO mappers.
 */
export enum WorkAuthorization {
  US_CITIZEN = 'US_CITIZEN',
  GREEN_CARD = 'GREEN_CARD',
  GC_EAD = 'GC_EAD',
  H1B = 'H1B',
  H4_EAD = 'H4_EAD',
  L1 = 'L1',
  F1_OPT = 'F1_OPT',
  F1_CPT = 'F1_CPT',
  TN = 'TN',
  OTHER = 'OTHER',
}

export enum Priority {
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
  CRITICAL = 'CRITICAL',
}

/** Candidate lifecycle status (frontend-aligned). */
export enum CandidateStatus {
  NEW = 'NEW',
  IN_PROGRESS = 'IN_PROGRESS',
  SHORTLISTED = 'SHORTLISTED',
  REJECTED = 'REJECTED',
}

/**
 * Candidate provenance / source (frontend-aligned). Manual Dice/Monster
 * downloads use DICE/MONSTER; the resume inbox itself is EMAIL_INBOX. WEB
 * ("Public web page") is a page a recruiter asked RAP to import by URL.
 */
export enum CandidateSource {
  LINKEDIN = 'LINKEDIN',
  DICE = 'DICE',
  MONSTER = 'MONSTER',
  INTERNAL = 'INTERNAL',
  REFERRAL = 'REFERRAL',
  DIRECT = 'DIRECT',
  HACKER_NEWS = 'HACKER_NEWS',
  GITHUB = 'GITHUB',
  EMAIL_INBOX = 'EMAIL_INBOX',
  WEB = 'WEB',
}

/** How RAP obtained a candidate from a source (`provenance[].method`). */
export enum ProvenanceMethod {
  PUBLIC_PAGE = 'PUBLIC_PAGE',
  OFFICIAL_API = 'OFFICIAL_API',
  EMAIL_ATTACHMENT = 'EMAIL_ATTACHMENT',
  MANUAL_UPLOAD = 'MANUAL_UPLOAD',
  INTERNAL_DB = 'INTERNAL_DB',
}

export enum InterviewMode {
  PHONE = 'PHONE',
  VIDEO = 'VIDEO',
  ONSITE = 'ONSITE',
}

/** Actor role inside the submission approval flow (RAP business rules 14–15). */
export enum SubmissionActorRole {
  RECRUITER = 'RECRUITER',
  RESOURCE_MANAGER = 'RESOURCE_MANAGER',
  ACCOUNT_MANAGER = 'ACCOUNT_MANAGER',
}

/** Professional reference relationship level (BRD §6.1 references rule). */
export enum ReferenceLevel {
  PROJECT_MANAGER = 'PROJECT_MANAGER',
  TEAM_LEAD = 'TEAM_LEAD',
  DIRECTOR = 'DIRECTOR',
  MANAGING_DIRECTOR = 'MANAGING_DIRECTOR',
  OTHER = 'OTHER',
}
