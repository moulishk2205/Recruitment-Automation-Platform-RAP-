import { ApiProperty } from '@nestjs/swagger';
import { Role } from '@rap/shared';
import { ArrayMinSize, IsArray, IsEnum } from 'class-validator';

export class AssignRolesDto {
  @ApiProperty({ enum: Role, isArray: true })
  @IsArray()
  @ArrayMinSize(1)
  @IsEnum(Role, { each: true })
  roles!: Role[];
}
