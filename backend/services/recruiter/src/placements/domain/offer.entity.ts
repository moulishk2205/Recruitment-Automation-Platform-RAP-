import { OfferStatus, StateMachine, TaxTerm } from '@rap/shared';

/**
 * Offer (RAP §5D, §7 rule 17). Created after a client selects a candidate;
 * acceptance triggers the PSA/W-9 document workflow and a Placement.
 */
export interface Offer {
  id: string;
  reference: string;
  candidateId: string;
  candidateName: string;
  requirementId: string;
  requirementTitle: string;
  clientName: string;
  submissionId: string | null;
  pipelineEntryId: string | null;
  status: OfferStatus;
  billRate: number | null;
  payRate: number | null;
  currency: string;
  startDate: string | null;
  location: string | null;
  taxTerm: TaxTerm | null;
  createdById: string | null;
  decidedById: string | null;
  decisionNote: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Legal offer transitions. */
export const offerStateMachine = new StateMachine<OfferStatus>('Offer', {
  [OfferStatus.EXTENDED]: [OfferStatus.ACCEPTED, OfferStatus.DECLINED, OfferStatus.RESCINDED],
  [OfferStatus.ACCEPTED]: [],
  [OfferStatus.DECLINED]: [],
  [OfferStatus.RESCINDED]: [],
});
