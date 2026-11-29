import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  FeSubmissionStatus,
  PaginationQueryDto,
  SubmissionStatus,
  TaxTerm,
  toFeSubmissionStatus,
} from '@rap/shared';
import { IsBoolean, IsEnum, IsNumber, IsOptional, IsString, Min } from 'class-validator';
import { Submission } from '../domain/submission.entity';

export class CreateSubmissionDto {
  @ApiProperty() @IsString() candidateId!: string;
  @ApiProperty() @IsString() requirementId!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() pipelineEntryId?: string;
  @ApiPropertyOptional({ enum: TaxTerm }) @IsOptional() @IsEnum(TaxTerm) taxTerm?: TaxTerm;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) submittedRate?: number;
  @ApiPropertyOptional({ default: 'USD' }) @IsOptional() @IsString() currency?: string;
  @ApiPropertyOptional({ default: true, description: 'Primary (true) or backup (false) submission' })
  @IsOptional()
  @IsBoolean()
  primary?: boolean;
}

export class RmDecisionDto {
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
}

export class ListSubmissionsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: SubmissionStatus }) @IsOptional() @IsEnum(SubmissionStatus) status?: SubmissionStatus;
  @ApiPropertyOptional() @IsOptional() @IsString() candidateId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() requirementId?: string;
}

/** Frontend submissionSchema superset. */
export interface SubmissionView {
  id: string;
  candidateName: string;
  requirementTitle: string;
  clientName: string;
  status: FeSubmissionStatus;
  submittedRate: number | null;
  currency: string;
  submittedAt: string;
  submittedBy: string | null;
  // extras
  reference: string;
  candidateId: string;
  requirementId: string;
  domainStatus: string;
  primary: boolean;
  taxTerm: string | null;
}

export function toSubmissionView(s: Submission): SubmissionView {
  return {
    id: s.id,
    candidateName: s.candidateName,
    requirementTitle: s.requirementTitle,
    clientName: s.clientName,
    status: toFeSubmissionStatus(s.status),
    submittedRate: s.submittedRate,
    currency: s.currency,
    submittedAt: s.createdAt,
    submittedBy: s.recruiterName,
    reference: s.reference,
    candidateId: s.candidateId,
    requirementId: s.requirementId,
    domainStatus: s.status,
    primary: s.primary,
    taxTerm: s.taxTerm,
  };
}
