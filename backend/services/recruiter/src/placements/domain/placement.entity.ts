import { PlacementStatus, StateMachine } from '@rap/shared';

/** A follow-up touchpoint logged against a placement (RAP §7 rule 18). */
export interface FollowUpLog {
  id: string;
  at: string;
  byId: string | null;
  note: string;
}

/**
 * Placement (RAP §5, §7 rule 18, §9). Created when an offer is accepted; drives
 * the bi-weekly post-placement follow-up schedule.
 */
export interface Placement {
  id: string;
  offerId: string;
  candidateId: string;
  candidateName: string;
  requirementId: string;
  requirementTitle: string;
  clientName: string;
  status: PlacementStatus;
  startDate: string;
  endDate: string | null;
  billRate: number | null;
  currency: string;
  /** ISO time of the next scheduled bi-weekly follow-up. */
  nextFollowUpAt: string | null;
  followUps: FollowUpLog[];
  recruiterId: string | null;
  createdAt: string;
  updatedAt: string;
}

export const placementStateMachine = new StateMachine<PlacementStatus>('Placement', {
  [PlacementStatus.ACTIVE]: [PlacementStatus.ON_HOLD, PlacementStatus.ENDED, PlacementStatus.TERMINATED],
  [PlacementStatus.ON_HOLD]: [PlacementStatus.ACTIVE, PlacementStatus.ENDED, PlacementStatus.TERMINATED],
  [PlacementStatus.ENDED]: [],
  [PlacementStatus.TERMINATED]: [],
});
