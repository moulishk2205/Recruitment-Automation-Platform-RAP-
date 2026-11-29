import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { PaginationQueryDto, Priority, RequirementStatus } from '@rap/shared';
import { IsEnum, IsOptional, IsString } from 'class-validator';
import { CreateRequirementDto } from './create-requirement.dto';

export class UpdateRequirementDto extends PartialType(CreateRequirementDto) {}

export class AssignRecruiterDto {
  @ApiProperty() @IsString() recruiterId!: string;
}

export class DeclineRequirementDto {
  @ApiPropertyOptional() @IsOptional() @IsString() reason?: string;
}

export class ListRequirementsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: RequirementStatus })
  @IsOptional()
  @IsEnum(RequirementStatus)
  status?: RequirementStatus;

  @ApiPropertyOptional({ enum: Priority })
  @IsOptional()
  @IsEnum(Priority)
  priority?: Priority;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  assignedRecruiterId?: string;
}
