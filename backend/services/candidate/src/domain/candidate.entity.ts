import { CandidateSource, CandidateStatus, WorkAuthorization } from '@rap/shared';
import { CandidateProvenanceEntry } from './provenance';
import { ProfessionalReference } from './reference';

/**
 * Candidate (consultant) domain entity (RAP §5E, §9). Richer than the frontend
 * `candidateSchema`; the DTO mapper projects it. Sensitive fields (ssnLast4)
 * are masked and only surfaced with candidate:read_sensitive.
 */
export interface Candidate {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  headline: string | null;
  location: string | null;
  /** IANA time zone for scheduling (BRD §10.4). */
  timeZone: string | null;
  avatarUrl: string | null;
  status: CandidateStatus;
  /** 0–100 AI match confidence (populated by the AI service; null until scored). */
  matchScore: number | null;
  experienceYears: number | null;
  skills: string[];
  workAuthorization: WorkAuthorization | null;
  /** Work-authorization document expiry (visa/EAD) — drives 60/30/15-day alerts. */
  workAuthExpiry: string | null;
  noticePeriodDays: number | null;
  /** Primary source (first provenance entry); null when not a known source. */
  source: CandidateSource | null;
  /** LinkedIn profile URL (linkedin.com hosts only); used for sourcing dedup. */
  linkedin: string | null;
  /** Exact page the person was found on (HN comment, GitHub profile); null for files. */
  sourceUrl: string | null;
  /** ISO time RAP retrieved the person from the primary source. */
  sourcedAt: string | null;
  /** One entry per contributing source; `[]` for manually created candidates. */
  provenance: CandidateProvenanceEntry[];

  /**
   * Requirement this candidate belongs to (recruiter workflow v2).
   * Candidates sourced for a requirement are scoped to it; a null value marks a
   * legacy/global candidate. The same person may appear under several
   * requirements as distinct rows (dedup is per-requirement).
   */
  requirementId: string | null;

  // ---- Compliance-relevant fields (RAP §7 business rules) ----
  /** True when currently staffed on a project. */
  onProject: boolean;
  /** ISO date the last project ended; used for the >4-week gap rule. */
  lastProjectEndDate: string | null;
  relocation: boolean;
  travelPercent: number | null;
  references: ProfessionalReference[];
  /** Resume formatting/metadata cleaned to SpairoTech standard (business rule 8). */
  resumeCleaned: boolean;
  /** Vendor that holds the candidate's H1B (for H1B validation + NCA/rate rules). */
  vendorId: string | null;
  /** Last 4 of SSN only — the full value is never stored here. */
  ssnLast4: string | null;

  // ---- Consent & communication preferences (RAP business rule 13) ----
  consentGiven: boolean;
  communicationPreferences: { email: boolean; sms: boolean };

  ownerId: string | null;
  createdAt: string;
  updatedAt: string;
}
