import { ApiPropertyOptional } from '@nestjs/swagger';
import { AuditAction, PaginationQueryDto } from '@rap/shared';
import { IsEnum, IsISO8601, IsOptional, IsString } from 'class-validator';

export class ListAuditQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: AuditAction })
  @IsOptional()
  @IsEnum(AuditAction)
  action?: AuditAction;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  actorId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  targetId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  targetType?: string;

  @ApiPropertyOptional({ description: 'ISO-8601 lower bound (inclusive)' })
  @IsOptional()
  @IsISO8601()
  from?: string;

  @ApiPropertyOptional({ description: 'ISO-8601 upper bound (inclusive)' })
  @IsOptional()
  @IsISO8601()
  to?: string;
}
