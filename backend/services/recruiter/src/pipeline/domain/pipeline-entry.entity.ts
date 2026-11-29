import { PipelineStage } from '@rap/shared';

export interface ScreeningNote {
  id: string;
  authorId: string | null;
  text: string;
  createdAt: string;
}

/**
 * A candidate's position in a requirement's pipeline (RAP §5C, §9). Candidate
 * and requirement names are denormalised so the frontend kanban card
 * (pipelineCardSchema) renders without extra lookups.
 */
export interface PipelineEntry {
  id: string;
  candidateId: string;
  candidateName: string;
  requirementId: string;
  requirementTitle: string;
  stage: PipelineStage;
  /** Backup vs primary (business rules 3 & 4). */
  isBackup: boolean;
  matchScore: number | null;
  recruiterId: string | null;
  notes: ScreeningNote[];
  screeningPassed: boolean | null;
  createdAt: string;
  updatedAt: string;
}
