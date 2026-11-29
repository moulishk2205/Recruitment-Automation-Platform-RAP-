import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaginationQueryDto } from '@rap/shared';
import { IsEmail, IsEnum, IsISO8601, IsOptional, IsString } from 'class-validator';

const STATUS = ['PROSPECT', 'ACTIVE', 'DORMANT', 'CHURNED'] as const;

export class ListAccountsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: STATUS }) @IsOptional() @IsEnum(STATUS) status?: (typeof STATUS)[number];
  @ApiPropertyOptional() @IsOptional() @IsString() ownerId?: string;
}

export class CreateAccountDto {
  @ApiProperty() @IsString() name!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() industry?: string;
  @ApiPropertyOptional({ enum: STATUS }) @IsOptional() @IsEnum(STATUS) status?: (typeof STATUS)[number];
  @ApiPropertyOptional() @IsOptional() @IsString() ownerId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() ownerName?: string;
  @ApiPropertyOptional() @IsOptional() @IsISO8601() contractStartDate?: string;
  @ApiPropertyOptional() @IsOptional() @IsISO8601() contractEndDate?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() slaPolicyId?: string;
}

export class UpdateAccountDto {
  @ApiPropertyOptional() @IsOptional() @IsString() name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() industry?: string;
  @ApiPropertyOptional({ enum: STATUS }) @IsOptional() @IsEnum(STATUS) status?: (typeof STATUS)[number];
  @ApiPropertyOptional() @IsOptional() @IsString() ownerId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() ownerName?: string;
  @ApiPropertyOptional() @IsOptional() @IsISO8601() contractEndDate?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() slaPolicyId?: string;
}

export class CreateContactDto {
  @ApiProperty() @IsString() name!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() title?: string;
  @ApiProperty() @IsEmail() email!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() phone?: string;
}
