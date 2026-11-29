import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  FeInterviewStatus,
  InterviewMode,
  InterviewStatus,
  PaginationQueryDto,
  toFeInterviewStatus,
} from '@rap/shared';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  Min,
} from 'class-validator';
import { Interview } from '../domain/interview.entity';

export class RequestInterviewDto {
  @ApiProperty() @IsString() candidateId!: string;
  @ApiProperty() @IsString() requirementId!: string;
  @ApiPropertyOptional({ default: 1 }) @IsOptional() @IsInt() @Min(1) round?: number;
  @ApiPropertyOptional({ enum: InterviewMode }) @IsOptional() @IsEnum(InterviewMode) mode?: InterviewMode;
}

export class ScheduleInterviewDto {
  @ApiProperty() @IsString() candidateId!: string;
  @ApiProperty() @IsString() requirementId!: string;
  @ApiProperty({ description: 'UTC ISO-8601 instant' }) @IsISO8601() scheduledAt!: string;
  @ApiProperty({ default: 45 }) @IsInt() @Min(5) @Max(480) durationMinutes!: number;
  @ApiProperty({ enum: InterviewMode }) @IsEnum(InterviewMode) mode!: InterviewMode;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  interviewers?: string[];

  @ApiPropertyOptional() @IsOptional() @IsUrl() meetingUrl?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() timeZone?: string;
  @ApiPropertyOptional({ default: 1 }) @IsOptional() @IsInt() @Min(1) round?: number;
}

export class RescheduleInterviewDto {
  @ApiProperty() @IsISO8601() scheduledAt!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() timeZone?: string;
}

export class InterviewFeedbackDto {
  @ApiProperty({ enum: ['COMPLETED', 'NO_SHOW'] })
  @IsEnum(['COMPLETED', 'NO_SHOW'])
  outcome!: 'COMPLETED' | 'NO_SHOW';

  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(1) @Max(5) rating?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() recommend?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() comments?: string;
}

export enum InterviewScope {
  UPCOMING = 'upcoming',
  TODAY = 'today',
  PAST = 'past',
}

export class ListInterviewsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: InterviewStatus, description: 'Interview state (not time scope)' })
  @IsOptional()
  @IsEnum(InterviewStatus)
  status?: InterviewStatus;

  @ApiPropertyOptional({ enum: InterviewScope, description: 'D2: time scope, separate from status' })
  @IsOptional()
  @IsEnum(InterviewScope)
  scope?: InterviewScope;

  @ApiPropertyOptional({ enum: InterviewMode })
  @IsOptional()
  @IsEnum(InterviewMode)
  mode?: InterviewMode;

  @ApiPropertyOptional() @IsOptional() @IsString() candidateId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() requirementId?: string;
}

export interface InterviewView {
  id: string;
  candidateName: string;
  requirementTitle: string;
  clientName: string;
  round: number;
  mode: string;
  status: FeInterviewStatus;
  scheduledAt: string;
  durationMinutes: number;
  interviewers: string[];
  meetingUrl: string | null;
  // extras
  candidateId: string;
  requirementId: string;
  domainStatus: string;
  timeZone: string | null;
}

export function toInterviewView(i: Interview): InterviewView {
  return {
    id: i.id,
    candidateName: i.candidateName,
    requirementTitle: i.requirementTitle,
    clientName: i.clientName,
    round: i.round,
    mode: i.mode,
    status: toFeInterviewStatus(i.status),
    scheduledAt: i.scheduledAt,
    durationMinutes: i.durationMinutes,
    interviewers: i.interviewers,
    meetingUrl: i.meetingUrl,
    candidateId: i.candidateId,
    requirementId: i.requirementId,
    domainStatus: i.status,
    timeZone: i.timeZone,
  };
}
