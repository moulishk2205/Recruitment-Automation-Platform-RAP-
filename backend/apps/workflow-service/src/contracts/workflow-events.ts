/**
 * Temporal workflow event contracts (RAP §11).
 *
 * These are the typed EVENT PAYLOADS and workflow identifiers exchanged between
 * the domain (which emits events) and the Temporal workers (which orchestrate
 * long-running flows). This module defines contracts only — no persistence and
 * no business rules live here; workflows invoke application-service activities
 * (see ./activities). Every workflow must be idempotent and retry-safe.
 */

export enum WorkflowType {
  REQUIREMENT_CREATED = 'RequirementCreated',
  CANDIDATE_CREATED = 'CandidateCreated',
  RESUME_UPLOADED = 'ResumeUploaded',
  CANDIDATE_MATCHED = 'CandidateMatched',
  COMPLIANCE_CHECK_REQUESTED = 'ComplianceCheckRequested',
  SUBMISSION_CREATED = 'SubmissionCreated',
  SUBMISSION_RM_APPROVED = 'SubmissionRMApproved',
  INTERVIEW_SCHEDULED = 'InterviewScheduled',
  INTERVIEW_COMPLETED = 'InterviewCompleted',
  PLACEMENT_CREATED = 'PlacementCreated',
  DOCUMENT_MISSING = 'DocumentMissing',
  DOCUMENT_EXPIRING = 'DocumentExpiring',
  NOTIFICATION_REQUESTED = 'NotificationRequested',
}

/** Envelope every workflow event shares (correlation + idempotency). */
export interface WorkflowEventBase {
  /** Correlation id propagated from the originating request. */
  correlationId: string;
  /** Idempotency key so re-delivery is a no-op. */
  idempotencyKey: string;
  /** ISO emit time. */
  emittedAt: string;
}

export interface RequirementCreatedEvent extends WorkflowEventBase {
  requirementId: string;
}
export interface CandidateCreatedEvent extends WorkflowEventBase {
  candidateId: string;
}
export interface ResumeUploadedEvent extends WorkflowEventBase {
  candidateId: string;
  documentId: string;
}
export interface CandidateMatchedEvent extends WorkflowEventBase {
  requirementId: string;
  candidateIds: string[];
}
export interface ComplianceCheckRequestedEvent extends WorkflowEventBase {
  candidateId: string;
  requirementId: string;
}
export interface SubmissionCreatedEvent extends WorkflowEventBase {
  submissionId: string;
}
export interface SubmissionRmApprovedEvent extends WorkflowEventBase {
  submissionId: string;
}
export interface InterviewScheduledEvent extends WorkflowEventBase {
  interviewId: string;
  scheduledAt: string;
}
export interface InterviewCompletedEvent extends WorkflowEventBase {
  interviewId: string;
  outcome: 'COMPLETED' | 'NO_SHOW';
}
export interface PlacementCreatedEvent extends WorkflowEventBase {
  placementId: string;
}
export interface DocumentMissingEvent extends WorkflowEventBase {
  ownerType: string;
  ownerId: string;
  documentType: string;
}
export interface DocumentExpiringEvent extends WorkflowEventBase {
  documentId: string;
  expiresAt: string;
}
export interface NotificationRequestedEvent extends WorkflowEventBase {
  userId: string;
  notificationType: string;
}

/** Maps a workflow type to its event payload shape. */
export interface WorkflowEventMap {
  [WorkflowType.REQUIREMENT_CREATED]: RequirementCreatedEvent;
  [WorkflowType.CANDIDATE_CREATED]: CandidateCreatedEvent;
  [WorkflowType.RESUME_UPLOADED]: ResumeUploadedEvent;
  [WorkflowType.CANDIDATE_MATCHED]: CandidateMatchedEvent;
  [WorkflowType.COMPLIANCE_CHECK_REQUESTED]: ComplianceCheckRequestedEvent;
  [WorkflowType.SUBMISSION_CREATED]: SubmissionCreatedEvent;
  [WorkflowType.SUBMISSION_RM_APPROVED]: SubmissionRmApprovedEvent;
  [WorkflowType.INTERVIEW_SCHEDULED]: InterviewScheduledEvent;
  [WorkflowType.INTERVIEW_COMPLETED]: InterviewCompletedEvent;
  [WorkflowType.PLACEMENT_CREATED]: PlacementCreatedEvent;
  [WorkflowType.DOCUMENT_MISSING]: DocumentMissingEvent;
  [WorkflowType.DOCUMENT_EXPIRING]: DocumentExpiringEvent;
  [WorkflowType.NOTIFICATION_REQUESTED]: NotificationRequestedEvent;
}

/** Human-readable description of what each workflow orchestrates (RAP §11). */
export const WORKFLOW_REGISTRY: Readonly<Record<WorkflowType, string>> = {
  [WorkflowType.REQUIREMENT_CREATED]: 'Parse requirement → request sourcing',
  [WorkflowType.CANDIDATE_CREATED]: 'Parse/enrich candidate profile',
  [WorkflowType.RESUME_UPLOADED]: 'Parse resume → update candidate',
  [WorkflowType.CANDIDATE_MATCHED]: 'Create shortlist recommendation',
  [WorkflowType.COMPLIANCE_CHECK_REQUESTED]: 'Validate candidate compliance',
  [WorkflowType.SUBMISSION_CREATED]: 'Compliance precheck → RM review reminder',
  [WorkflowType.SUBMISSION_RM_APPROVED]: 'Emit client submission event',
  [WorkflowType.INTERVIEW_SCHEDULED]: 'Schedule T-10m + backup reminder events',
  [WorkflowType.INTERVIEW_COMPLETED]: 'Advance pipeline / start offer workflow',
  [WorkflowType.PLACEMENT_CREATED]: 'Schedule bi-weekly follow-up workflow',
  [WorkflowType.DOCUMENT_MISSING]: 'Document reminder workflow',
  [WorkflowType.DOCUMENT_EXPIRING]: 'Expiry alert workflow (60/30/15 days)',
  [WorkflowType.NOTIFICATION_REQUESTED]: 'Provider delivery workflow',
};
