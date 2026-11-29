import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { EmploymentType, Priority, TaxTerm, WorkAuthorization } from '@rap/shared';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';

export class CreateRequirementDto {
  @ApiProperty() @IsString() title!: string;
  @ApiProperty() @IsString() clientName!: string;

  @ApiPropertyOptional() @IsOptional() @IsString() endClientName?: string;
  @ApiProperty() @IsString() location!: string;
  @ApiPropertyOptional({ default: false }) @IsOptional() @IsBoolean() remote?: boolean;

  @ApiProperty({ enum: EmploymentType }) @IsEnum(EmploymentType) employmentType!: EmploymentType;
  @ApiPropertyOptional({ enum: Priority }) @IsOptional() @IsEnum(Priority) priority?: Priority;

  @ApiProperty({ minimum: 1 }) @IsInt() @Min(1) openings!: number;

  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) minExperienceYears?: number;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  skills?: string[];

  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) rateMin?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) rateMax?: number;
  @ApiPropertyOptional({ default: 'USD' }) @IsOptional() @IsString() currency?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() targetCloseDate?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() employerId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() vendorId?: string;

  @ApiPropertyOptional({ enum: WorkAuthorization, isArray: true })
  @IsOptional()
  @IsArray()
  @IsEnum(WorkAuthorization, { each: true })
  workAuthorizationsAllowed?: WorkAuthorization[];

  @ApiPropertyOptional({ enum: TaxTerm, isArray: true })
  @IsOptional()
  @IsArray()
  @IsEnum(TaxTerm, { each: true })
  taxTermsAllowed?: TaxTerm[];

  @ApiPropertyOptional({ default: false, description: 'Open immediately instead of DRAFT.' })
  @IsOptional()
  @IsBoolean()
  openImmediately?: boolean;
}
