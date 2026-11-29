import { ApiPropertyOptional } from '@nestjs/swagger';
import { PaginationQueryDto, Role } from '@rap/shared';
import { IsEnum, IsOptional, IsString } from 'class-validator';
import { UserStatus } from '../domain/user.entity';

export class ListUsersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: Role })
  @IsOptional()
  @IsEnum(Role)
  role?: Role;

  @ApiPropertyOptional({ enum: UserStatus })
  @IsOptional()
  @IsEnum(UserStatus)
  status?: UserStatus;
}
