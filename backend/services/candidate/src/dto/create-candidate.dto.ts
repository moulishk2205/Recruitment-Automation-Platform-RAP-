import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CandidateSource, WorkAuthorization } from '@rap/shared';
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

export class CreateCandidateDto {
  @ApiProperty() @IsString() firstName!: string;
  @ApiProperty() @IsString() lastName!: string;
  @ApiProperty() @IsEmail() email!: string;

  @ApiPropertyOptional() @IsOptional() @IsString() phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() headline?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() location?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() timeZone?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  skills?: string[];

  @ApiPropertyOptional({ enum: WorkAuthorization })
  @IsOptional()
  @IsEnum(WorkAuthorization)
  workAuthorization?: WorkAuthorization;

  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) @Max(60) experienceYears?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) noticePeriodDays?: number;

  @ApiPropertyOptional({ enum: CandidateSource })
  @IsOptional()
  @IsEnum(CandidateSource)
  source?: CandidateSource;

  @ApiPropertyOptional() @IsOptional() @IsBoolean() relocation?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(100) travelPercent?: number;

  @ApiPropertyOptional({ description: 'Public profile URL (LinkedIn etc.)' })
  @IsOptional()
  @IsString()
  linkedin?: string;

  /** Requirement scope. Usually set by the requirement-scoped route, not the client. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  requirementId?: string;
}
