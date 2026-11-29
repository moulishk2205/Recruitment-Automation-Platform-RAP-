import { ApiPropertyOptional } from '@nestjs/swagger';
import { CandidateSource, CandidateStatus, PaginationQueryDto, WorkAuthorization } from '@rap/shared';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, Min } from 'class-validator';

export class ListCandidatesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: CandidateStatus })
  @IsOptional()
  @IsEnum(CandidateStatus)
  status?: CandidateStatus;

  @ApiPropertyOptional({ enum: WorkAuthorization })
  @IsOptional()
  @IsEnum(WorkAuthorization)
  workAuthorization?: WorkAuthorization;

  @ApiPropertyOptional({ enum: CandidateSource })
  @IsOptional()
  @IsEnum(CandidateSource)
  source?: CandidateSource;

  @ApiPropertyOptional({ description: 'Filter by a single skill (exact, case-insensitive)' })
  @IsOptional()
  @IsString()
  skill?: string;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  minExperienceYears?: number;
}
