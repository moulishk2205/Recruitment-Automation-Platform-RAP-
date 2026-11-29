import { SubmissionStatus, TaxTerm } from '@rap/shared';

export interface SubmissionTimelineEvent {
  status: SubmissionStatus;
  at: string;
  byId: string | null;
  byRole: string | null;
  note?: string;
}

/** Snapshot of the compliance evaluation captured at submission time. */
export interface ComplianceSnapshot {
  status: string;
  passed: boolean;
  allowBackupOnly: boolean;
  blockingReasons: string[];
  evaluatedAt: string;
}

/**
 * Submission (RAP §5C, §9). Flows recruiter → RM → (AM) client, gated by
 * compliance. The `timeline` is append-only and immutable (RAP §8).
 */
export interface Submission {
  id: string;
  reference: string;
  candidateId: string;
  candidateName: string;
  requirementId: string;
  requirementTitle: string;
  clientName: string;
  recruiterId: string | null;
  recruiterName: string | null;
  status: SubmissionStatus;
  primary: boolean;
  taxTerm: TaxTerm | null;
  submittedRate: number | null;
  currency: string;
  pipelineEntryId: string | null;
  compliance: ComplianceSnapshot | null;
  rmDecisionById: string | null;
  rmNotes: string | null;
  amSubmittedById: string | null;
  timeline: SubmissionTimelineEvent[];
  createdAt: string;
  updatedAt: string;
}
