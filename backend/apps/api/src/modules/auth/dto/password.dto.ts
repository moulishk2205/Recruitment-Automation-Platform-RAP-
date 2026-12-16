import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, Matches, MinLength } from 'class-validator';

export class ForgotPasswordDto {
  @ApiProperty()
  @IsEmail()
  email!: string;
}

export class ResetPasswordDto {
  @ApiProperty()
  @IsString()
  token!: string;

  @ApiProperty({
    minLength: 12,
    description: 'Min 12 chars incl. upper, lower, number, symbol.',
  })
  @IsString()
  @MinLength(12)
  @Matches(/[A-Z]/, { message: 'Include an uppercase letter' })
  @Matches(/[a-z]/, { message: 'Include a lowercase letter' })
  @Matches(/[0-9]/, { message: 'Include a number' })
  @Matches(/[^A-Za-z0-9]/, { message: 'Include a symbol' })
  password!: string;
}

/** Signed-in password change. Same policy as a reset. */
export class ChangePasswordDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  currentPassword!: string;

  @ApiProperty({
    minLength: 12,
    description: 'Min 12 chars incl. upper, lower, number, symbol.',
  })
  @IsString()
  @MinLength(12)
  @Matches(/[A-Z]/, { message: 'Include an uppercase letter' })
  @Matches(/[a-z]/, { message: 'Include a lowercase letter' })
  @Matches(/[0-9]/, { message: 'Include a number' })
  @Matches(/[^A-Za-z0-9]/, { message: 'Include a symbol' })
  newPassword!: string;
}

export class MfaVerifyDto {
  @ApiProperty()
  @IsString()
  challengeId!: string;

  @ApiProperty()
  @IsString()
  code!: string;
}
