import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

const SEVERITY = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
const ENTITY_TYPE = ['REQUIREMENT', 'SUBMISSION', 'INTERVIEW', 'TICKET'] as const;

export class CreateSlaPolicyDto {
  @ApiProperty() @IsString() name!: string;
  @ApiProperty({ enum: ENTITY_TYPE }) @IsEnum(ENTITY_TYPE) entityType!: (typeof ENTITY_TYPE)[number];
  @ApiProperty() @IsString() fromStatus!: string;
  @ApiProperty() @IsString() toStatus!: string;
  @ApiProperty() @IsInt() @Min(1) targetHours!: number;
  @ApiProperty({ default: 80 }) @IsInt() @Min(1) @Max(100) warnAtPercent!: number;
  @ApiProperty({ enum: SEVERITY }) @IsEnum(SEVERITY) severity!: (typeof SEVERITY)[number];
  @ApiPropertyOptional({ default: true }) @IsOptional() @IsBoolean() active?: boolean;
}

export class UpdateSlaPolicyDto {
  @ApiPropertyOptional() @IsOptional() @IsString() name?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) targetHours?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(100) warnAtPercent?: number;
  @ApiPropertyOptional({ enum: SEVERITY }) @IsOptional() @IsEnum(SEVERITY) severity?: (typeof SEVERITY)[number];
  @ApiPropertyOptional() @IsOptional() @IsBoolean() active?: boolean;
}

export class SlaBreachQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() status?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() severity?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() ownerId?: string;
}

export class EscalationQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() status?: string;
}

export class CreateEscalationDto {
  @ApiProperty() @IsString() reason!: string;
  @ApiProperty() @IsString() entityType!: string;
  @ApiProperty() @IsString() entityId!: string;
  @ApiPropertyOptional({ enum: SEVERITY }) @IsOptional() @IsEnum(SEVERITY) severity?: (typeof SEVERITY)[number];
  @ApiPropertyOptional() @IsOptional() @IsString() assignedTo?: string;
}

export class ResolveEscalationDto {
  @ApiProperty() @IsString() resolution!: string;
}
