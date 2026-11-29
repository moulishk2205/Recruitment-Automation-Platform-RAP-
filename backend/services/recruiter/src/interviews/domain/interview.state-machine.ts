import { InterviewStatus, StateMachine } from '@rap/shared';

const S = InterviewStatus;

/** Legal interview status transitions (RAP §6). */
export const interviewStateMachine = new StateMachine<InterviewStatus>('Interview', {
  [S.REQUESTED]: [S.SCHEDULED, S.CANCELLED],
  [S.SCHEDULED]: [S.CONFIRMED, S.RESCHEDULE_REQUESTED, S.CANCELLED, S.COMPLETED, S.NO_SHOW],
  [S.CONFIRMED]: [S.COMPLETED, S.NO_SHOW, S.RESCHEDULE_REQUESTED, S.CANCELLED],
  [S.RESCHEDULE_REQUESTED]: [S.SCHEDULED, S.CANCELLED],
  [S.COMPLETED]: [],
  [S.CANCELLED]: [],
  [S.NO_SHOW]: [],
});
