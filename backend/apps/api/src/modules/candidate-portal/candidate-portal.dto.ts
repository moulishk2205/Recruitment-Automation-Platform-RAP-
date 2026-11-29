import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaginationQueryDto } from '@rap/shared';
import { IsArray, IsBoolean, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

/** Candidate-editable profile fields (self-service). */
export class UpdateMyProfileDto {
  @ApiPropertyOptional() @IsOptional() @IsString() phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() headline?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() location?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() timeZone?: string;
  @ApiPropertyOptional({ type: [String] })
  @IsOptional() @IsArray() @IsString({ each: true })
  skills?: string[];
  @ApiPropertyOptional() @IsOptional() @IsBoolean() relocation?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) noticePeriodDays?: number;
}

export class JobSearchQueryDto extends PaginationQueryDto {}

export class SendMessageDto {
  @ApiProperty() @IsString() @MaxLength(4000) body!: string;
}
