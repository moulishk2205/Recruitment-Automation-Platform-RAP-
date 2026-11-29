import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsStrongPassword, Role } from '@rap/shared';
import { ArrayMinSize, IsArray, IsEmail, IsEnum, IsOptional, IsString } from 'class-validator';

export class CreateUserDto {
  @ApiProperty({ example: 'new.user@spairotech.com' })
  @IsEmail()
  email!: string;

  @ApiProperty({
    minLength: 12,
    description: 'Min 12 chars incl. upper, lower, number, symbol (enforced server-side).',
  })
  @IsStrongPassword()
  password!: string;

  @ApiProperty()
  @IsString()
  firstName!: string;

  @ApiProperty()
  @IsString()
  lastName!: string;

  @ApiProperty({ enum: Role, isArray: true })
  @IsArray()
  @ArrayMinSize(1)
  @IsEnum(Role, { each: true })
  roles!: Role[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  jobTitle?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  organizationId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  phone?: string;
}
