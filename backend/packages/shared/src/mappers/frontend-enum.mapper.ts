/**
 * Frontend enum projection.
 *
 * The RAP domain uses rich state machines; the current frontend build parses a
 * narrower set of enum values with strict Zod `.enum()` checks. These pure
 * functions project a domain value onto the exact string the frontend expects,
 * so every DTO the frontend consumes carries values its parser accepts.
 *
 * DTOs may additionally carry the full domain value under a separate field
 * (e.g. `domainStatus`); the frontend's object schemas strip unknown keys, so
 * extra richness is safe to include.
 */
import {
  InterviewStatus,
  PipelineStage,
  RequirementStatus,
  SubmissionStatus,
} from '../enums/state.enums';
import { WorkAuthorization } from '../enums/recruitment.enums';

export type FeRequirementStatus =
  | 'DRAFT'
  | 'OPEN'
  | 'SOURCING'
  | 'INTERVIEWING'
  | 'ON_HOLD'
  | 'CLOSED'
  | 'FILLED';

export type FePipelineStage =
  | 'SOURCED'
  | 'SCREENING'
  | 'SUBMITTED'
  | 'INTERVIEW'
  | 'OFFER'
  | 'PLACED';

export type FeSubmissionStatus =
  | 'SUBMITTED'
  | 'CLIENT_REVIEW'
  | 'INTERVIEW'
  | 'REJECTED'
  | 'OFFERED'
  | 'PLACED';

export type FeInterviewStatus =
  | 'SCHEDULED'
  | 'CONFIRMED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'NO_SHOW';

export type FeWorkAuthorization =
  | 'CITIZEN'
  | 'PERMANENT_RESIDENT'
  | 'H1B'
  | 'H4_EAD'
  | 'OPT'
  | 'CPT'
  | 'TN'
  | 'OTHER';

export function toFeRequirementStatus(status: RequirementStatus): FeRequirementStatus {
  switch (status) {
    case RequirementStatus.DRAFT:
      return 'DRAFT';
    case RequirementStatus.OPEN:
    case RequirementStatus.ASSIGNED:
    case RequirementStatus.ACCEPTED:
      return 'OPEN';
    case RequirementStatus.SOURCING:
    case RequirementStatus.SHORTLISTED:
      return 'SOURCING';
    case RequirementStatus.ON_HOLD:
      return 'ON_HOLD';
    case RequirementStatus.CLOSED:
    case RequirementStatus.CANCELLED:
      return 'CLOSED';
    default:
      return 'OPEN';
  }
}

export function toFePipelineStage(stage: PipelineStage): FePipelineStage {
  switch (stage) {
    case PipelineStage.SOURCED:
      return 'SOURCED';
    case PipelineStage.SCREENING:
    case PipelineStage.COMPLIANCE_PENDING:
    case PipelineStage.READY_FOR_SUBMISSION:
    case PipelineStage.ON_HOLD:
    case PipelineStage.BACKUP:
    case PipelineStage.REJECTED:
    case PipelineStage.WITHDRAWN:
      return 'SCREENING';
    case PipelineStage.SUBMITTED:
    case PipelineStage.CLIENT_REVIEW:
      return 'SUBMITTED';
    case PipelineStage.INTERVIEW_SCHEDULED:
    case PipelineStage.INTERVIEW_COMPLETED:
      return 'INTERVIEW';
    case PipelineStage.OFFER_PENDING:
    case PipelineStage.OFFER_EXTENDED:
      return 'OFFER';
    case PipelineStage.PLACED:
      return 'PLACED';
    default:
      return 'SCREENING';
  }
}

/** Stages excluded from the frontend kanban board (terminal-negative). */
export const BOARD_HIDDEN_STAGES: readonly PipelineStage[] = [
  PipelineStage.REJECTED,
  PipelineStage.WITHDRAWN,
];

export function toFeSubmissionStatus(status: SubmissionStatus): FeSubmissionStatus {
  switch (status) {
    case SubmissionStatus.DRAFT:
    case SubmissionStatus.COMPLIANCE_REVIEW:
    case SubmissionStatus.PENDING_RM_APPROVAL:
    case SubmissionStatus.RM_CHANGES_REQUESTED:
    case SubmissionStatus.RM_APPROVED:
      return 'SUBMITTED';
    case SubmissionStatus.CLIENT_SUBMITTED:
    case SubmissionStatus.CLIENT_REVIEW:
      return 'CLIENT_REVIEW';
    case SubmissionStatus.INTERVIEW_REQUESTED:
      return 'INTERVIEW';
    case SubmissionStatus.REJECTED:
    case SubmissionStatus.WITHDRAWN:
    case SubmissionStatus.EXPIRED:
      return 'REJECTED';
    default:
      return 'SUBMITTED';
  }
}

export function toFeInterviewStatus(status: InterviewStatus): FeInterviewStatus {
  switch (status) {
    case InterviewStatus.REQUESTED:
    case InterviewStatus.SCHEDULED:
    case InterviewStatus.RESCHEDULE_REQUESTED:
      return 'SCHEDULED';
    case InterviewStatus.CONFIRMED:
      return 'CONFIRMED';
    case InterviewStatus.COMPLETED:
      return 'COMPLETED';
    case InterviewStatus.CANCELLED:
      return 'CANCELLED';
    case InterviewStatus.NO_SHOW:
      return 'NO_SHOW';
    default:
      return 'SCHEDULED';
  }
}

export function toFeWorkAuthorization(
  auth: WorkAuthorization | null | undefined,
): FeWorkAuthorization | null {
  switch (auth) {
    case WorkAuthorization.US_CITIZEN:
      return 'CITIZEN';
    case WorkAuthorization.GREEN_CARD:
    case WorkAuthorization.GC_EAD:
      return 'PERMANENT_RESIDENT';
    case WorkAuthorization.H1B:
      return 'H1B';
    case WorkAuthorization.H4_EAD:
      return 'H4_EAD';
    case WorkAuthorization.F1_OPT:
      return 'OPT';
    case WorkAuthorization.F1_CPT:
      return 'CPT';
    case WorkAuthorization.TN:
      return 'TN';
    case WorkAuthorization.L1:
    case WorkAuthorization.OTHER:
      return 'OTHER';
    default:
      return null;
  }
}
