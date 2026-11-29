import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { TaxTerm } from '@rap/shared';
import { IsBoolean, IsEnum, IsOptional, IsString } from 'class-validator';

export class EvaluateComplianceDto {
  @ApiProperty() @IsString() candidateId!: string;
  @ApiProperty() @IsString() requirementId!: string;

  @ApiPropertyOptional({ enum: TaxTerm }) @IsOptional() @IsEnum(TaxTerm) taxTerm?: TaxTerm;

  @ApiPropertyOptional({ default: true, description: 'Evaluate as a primary submission' })
  @IsOptional()
  @IsBoolean()
  primary?: boolean;

  @ApiPropertyOptional({ description: 'Whether the internal DB was searched first (rule 1)' })
  @IsOptional()
  @IsBoolean()
  internalSearchPerformed?: boolean;

  @ApiPropertyOptional({ description: 'Interview within ±48h (rule 4); computed by submission flow' })
  @IsOptional()
  @IsBoolean()
  interviewConflict?: boolean;
}
