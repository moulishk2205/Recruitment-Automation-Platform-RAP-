import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { FePipelineStage, PaginationQueryDto, PipelineStage, toFePipelineStage } from '@rap/shared';
import { IsEnum, IsOptional, IsString } from 'class-validator';
import { PipelineEntry } from '../domain/pipeline-entry.entity';

export class CreatePipelineEntryDto {
  @ApiProperty() @IsString() candidateId!: string;
  @ApiProperty() @IsString() requirementId!: string;
}

export class TransitionStageDto {
  @ApiProperty({ enum: PipelineStage }) @IsEnum(PipelineStage) stage!: PipelineStage;
  @ApiPropertyOptional() @IsOptional() @IsString() note?: string;
}

export class AddNoteDto {
  @ApiProperty() @IsString() text!: string;
}

export class ScreeningResultDto {
  @ApiProperty() @IsEnum(['PASS', 'FAIL']) result!: 'PASS' | 'FAIL';
  @ApiPropertyOptional() @IsOptional() @IsString() note?: string;
}

export class ListPipelineQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() requirementId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() candidateId?: string;

  @ApiPropertyOptional({ enum: PipelineStage })
  @IsOptional()
  @IsEnum(PipelineStage)
  stage?: PipelineStage;
}

/** Frontend pipelineCardSchema superset. */
export interface PipelineCardView {
  id: string;
  candidateId: string;
  candidateName: string;
  requirementTitle: string;
  stage: FePipelineStage;
  matchScore: number | null;
  updatedAt: string;
  // extras
  requirementId: string;
  domainStage: string;
  isBackup: boolean;
  recruiterId: string | null;
  screeningPassed: boolean | null;
}

export function toPipelineCard(e: PipelineEntry): PipelineCardView {
  return {
    id: e.id,
    candidateId: e.candidateId,
    candidateName: e.candidateName,
    requirementTitle: e.requirementTitle,
    stage: toFePipelineStage(e.stage),
    matchScore: e.matchScore,
    updatedAt: e.updatedAt,
    requirementId: e.requirementId,
    domainStage: e.stage,
    isBackup: e.isBackup,
    recruiterId: e.recruiterId,
    screeningPassed: e.screeningPassed,
  };
}
