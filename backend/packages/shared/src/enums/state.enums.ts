/**
 * Domain state-machine enumerations (authoritative, internal).
 *
 * These are the RICH states from the RAP spec that drive transition validation
 * and business rules. They are intentionally broader than the narrower
 * presentation enums the current frontend build parses; DTO mappers
 * (see ../mappers) project these onto the frontend vocabulary at the API
 * boundary so both models can coexist.
 */

export enum RequirementStatus {
  DRAFT = 'DRAFT',
  OPEN = 'OPEN',
  ASSIGNED = 'ASSIGNED',
  ACCEPTED = 'ACCEPTED',
  SOURCING = 'SOURCING',
  SHORTLISTED = 'SHORTLISTED',
  ON_HOLD = 'ON_HOLD',
  CLOSED = 'CLOSED',
  CANCELLED = 'CANCELLED',
}

export enum PipelineStage {
  SOURCED = 'SOURCED',
  SCREENING = 'SCREENING',
  COMPLIANCE_PENDING = 'COMPLIANCE_PENDING',
  READY_FOR_SUBMISSION = 'READY_FOR_SUBMISSION',
  SUBMITTED = 'SUBMITTED',
  CLIENT_REVIEW = 'CLIENT_REVIEW',
  INTERVIEW_SCHEDULED = 'INTERVIEW_SCHEDULED',
  INTERVIEW_COMPLETED = 'INTERVIEW_COMPLETED',
  OFFER_PENDING = 'OFFER_PENDING',
  OFFER_EXTENDED = 'OFFER_EXTENDED',
  PLACED = 'PLACED',
  REJECTED = 'REJECTED',
  WITHDRAWN = 'WITHDRAWN',
  ON_HOLD = 'ON_HOLD',
  BACKUP = 'BACKUP',
}

export enum SubmissionStatus {
  DRAFT = 'DRAFT',
  COMPLIANCE_REVIEW = 'COMPLIANCE_REVIEW',
  PENDING_RM_APPROVAL = 'PENDING_RM_APPROVAL',
  RM_CHANGES_REQUESTED = 'RM_CHANGES_REQUESTED',
  RM_APPROVED = 'RM_APPROVED',
  CLIENT_SUBMITTED = 'CLIENT_SUBMITTED',
  CLIENT_REVIEW = 'CLIENT_REVIEW',
  INTERVIEW_REQUESTED = 'INTERVIEW_REQUESTED',
  REJECTED = 'REJECTED',
  WITHDRAWN = 'WITHDRAWN',
  EXPIRED = 'EXPIRED',
}

export enum InterviewStatus {
  REQUESTED = 'REQUESTED',
  SCHEDULED = 'SCHEDULED',
  CONFIRMED = 'CONFIRMED',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
  NO_SHOW = 'NO_SHOW',
  RESCHEDULE_REQUESTED = 'RESCHEDULE_REQUESTED',
}

export enum DocumentStatus {
  MISSING = 'MISSING',
  UPLOADED = 'UPLOADED',
  UNDER_REVIEW = 'UNDER_REVIEW',
  VALID = 'VALID',
  EXPIRED = 'EXPIRED',
  REJECTED = 'REJECTED',
}

export enum ComplianceStatus {
  NOT_STARTED = 'NOT_STARTED',
  IN_PROGRESS = 'IN_PROGRESS',
  PASSED = 'PASSED',
  FAILED = 'FAILED',
  OVERRIDE_REQUIRED = 'OVERRIDE_REQUIRED',
}

/** Offer lifecycle (RAP §7 rule 17: selection → offer → PSA/W-9). */
export enum OfferStatus {
  EXTENDED = 'EXTENDED',
  ACCEPTED = 'ACCEPTED',
  DECLINED = 'DECLINED',
  RESCINDED = 'RESCINDED',
}

/** Placement lifecycle (RAP §7 rule 18: placement → bi-weekly follow-up). */
export enum PlacementStatus {
  ACTIVE = 'ACTIVE',
  ON_HOLD = 'ON_HOLD',
  ENDED = 'ENDED',
  TERMINATED = 'TERMINATED',
}
