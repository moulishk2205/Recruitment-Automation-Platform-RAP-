import { RequirementStatus, StateMachine } from '@rap/shared';

/**
 * Legal requirement lifecycle transitions (RAP §6). Enforced by
 * `requirementStateMachine.assert(from, to)` before any status change.
 */
export const requirementStateMachine = new StateMachine<RequirementStatus>('Requirement', {
  [RequirementStatus.DRAFT]: [RequirementStatus.OPEN, RequirementStatus.CANCELLED],
  [RequirementStatus.OPEN]: [
    RequirementStatus.ASSIGNED,
    RequirementStatus.ON_HOLD,
    RequirementStatus.CLOSED,
    RequirementStatus.CANCELLED,
  ],
  [RequirementStatus.ASSIGNED]: [
    RequirementStatus.ACCEPTED,
    RequirementStatus.OPEN, // declined → back to the pool
    RequirementStatus.ON_HOLD,
    RequirementStatus.CANCELLED,
  ],
  [RequirementStatus.ACCEPTED]: [
    RequirementStatus.SOURCING,
    RequirementStatus.ON_HOLD,
    RequirementStatus.CANCELLED,
  ],
  [RequirementStatus.SOURCING]: [
    RequirementStatus.SHORTLISTED,
    RequirementStatus.ON_HOLD,
    RequirementStatus.CLOSED,
    RequirementStatus.CANCELLED,
  ],
  [RequirementStatus.SHORTLISTED]: [
    RequirementStatus.SOURCING,
    RequirementStatus.ON_HOLD,
    RequirementStatus.CLOSED,
    RequirementStatus.CANCELLED,
  ],
  [RequirementStatus.ON_HOLD]: [
    RequirementStatus.OPEN,
    RequirementStatus.SOURCING,
    RequirementStatus.CLOSED,
    RequirementStatus.CANCELLED,
  ],
  [RequirementStatus.CLOSED]: [],
  [RequirementStatus.CANCELLED]: [],
});
