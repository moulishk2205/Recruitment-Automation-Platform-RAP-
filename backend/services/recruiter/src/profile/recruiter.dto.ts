import { ApiPropertyOptional } from '@nestjs/swagger';
import { PaginationQueryDto } from '@rap/shared';
import { IsArray, IsInt, IsOptional, IsString, Min } from 'class-validator';

export class UpdateRecruiterProfileDto {
  @ApiPropertyOptional() @IsOptional() @IsString() displayName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() timeZone?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  specializations?: string[];

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  weeklyTarget?: number;
}

export class MyRequirementsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() status?: string;
}
