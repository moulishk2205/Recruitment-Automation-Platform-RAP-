import { InterviewMode, InterviewStatus } from '@rap/shared';

export interface InterviewFeedback {
  authorId: string | null;
  rating: number | null;
  recommend: boolean | null;
  comments: string;
  createdAt: string;
}

/** Interview (RAP §5 /interviews, §9). Names denormalised for the FE card. */
export interface Interview {
  id: string;
  candidateId: string;
  candidateName: string;
  requirementId: string;
  requirementTitle: string;
  clientName: string;
  round: number;
  mode: InterviewMode;
  status: InterviewStatus;
  /** UTC instant; scheduling also stores the IANA zone (RAP: UTC internally). */
  scheduledAt: string;
  timeZone: string | null;
  durationMinutes: number;
  interviewers: string[];
  meetingUrl: string | null;
  recruiterId: string | null;
  feedback: InterviewFeedback | null;
  createdAt: string;
  updatedAt: string;
}
