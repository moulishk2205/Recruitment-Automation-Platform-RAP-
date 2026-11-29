/**
 * Temporal activity contracts (RAP §11).
 *
 * Activities are the ONLY way a workflow touches the system: each maps to an
 * application-service call in the API. Workflows contain orchestration/retry
 * logic; activities contain the effect. Implementations live in the API/worker
 * and are injected into the Temporal worker — this file is the shared interface.
 */
export interface WorkflowActivities {
  // AI / parsing (delegated to the FastAPI AiServiceClient)
  parseRequirement(requirementId: string): Promise<void>;
  parseResume(candidateId: string, documentId: string): Promise<void>;
  enrichCandidate(candidateId: string): Promise<void>;
  matchCandidates(requirementId: string): Promise<string[]>;

  // Workflow steps
  requestSourcing(requirementId: string): Promise<void>;
  createShortlistRecommendation(requirementId: string, candidateIds: string[]): Promise<void>;
  runComplianceCheck(candidateId: string, requirementId: string): Promise<{ passed: boolean }>;
  remindRmReview(submissionId: string): Promise<void>;
  emitClientSubmission(submissionId: string): Promise<void>;
  scheduleInterviewReminders(interviewId: string, scheduledAt: string): Promise<void>;
  advancePipelineAfterInterview(interviewId: string, outcome: string): Promise<void>;
  schedulePlacementFollowUps(placementId: string): Promise<void>;
  remindMissingDocument(ownerType: string, ownerId: string, documentType: string): Promise<void>;
  alertDocumentExpiring(documentId: string, expiresAt: string): Promise<void>;
  deliverNotification(userId: string, notificationType: string): Promise<void>;
}

/** DI token for the activity implementation supplied to the Temporal worker. */
export const WORKFLOW_ACTIVITIES = Symbol('WORKFLOW_ACTIVITIES');
