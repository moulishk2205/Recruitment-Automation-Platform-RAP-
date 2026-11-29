import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { CandidateStatus } from '@rap/shared';
import { IsBoolean, IsEnum, IsOptional, IsString } from 'class-validator';
import { CreateCandidateDto } from './create-candidate.dto';

export class UpdateCandidateDto extends PartialType(CreateCandidateDto) {
  @ApiPropertyOptional({ enum: CandidateStatus })
  @IsOptional()
  @IsEnum(CandidateStatus)
  status?: CandidateStatus;

  @ApiPropertyOptional() @IsOptional() @IsString() lastProjectEndDate?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() onProject?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() workAuthExpiry?: string;
}

export class UpdateConsentDto {
  @ApiPropertyOptional() @IsOptional() @IsBoolean() consentGiven?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() email?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() sms?: boolean;
}

export class DedupCheckDto {
  @ApiPropertyOptional() @IsOptional() @IsString() email?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() name?: string;
}
