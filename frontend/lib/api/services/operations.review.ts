import { apiClient } from "@/lib/api/client";

/**
 * RM decision actions on a submission.
 *
 * Kept beside the other submission services rather than inside the Operations
 * portal module because the same three endpoints back any reviewer surface
 * (Operations today, Recruiting Manager later).
 *
 * All three take `RmDecisionDto { notes?: string }`.
 */

export type RmDecision = "approve" | "reject" | "request-changes";

const PERMISSION_BY_DECISION: Record<RmDecision, string> = {
  approve: "submission:approve",
  reject: "submission:approve",
  "request-changes": "submission:review",
};

export const submissionsReviewMutations = {
  /**
   * POST /submissions/:id/rm/{approve|reject|request-changes}
   *
   * The backend enforces the permission in `PERMISSION_BY_DECISION`; the UI
   * gates the buttons with the same values so the two cannot drift.
   */
  async decide(id: string, decision: RmDecision, notes?: string): Promise<void> {
    await apiClient.post<void>(`/submissions/${id}/rm/${decision}`, {
      notes: notes?.trim() || undefined,
    });
  },

  permissionFor(decision: RmDecision): string {
    return PERMISSION_BY_DECISION[decision];
  },
};
