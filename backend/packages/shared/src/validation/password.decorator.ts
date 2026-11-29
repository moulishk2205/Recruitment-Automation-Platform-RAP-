import { applyDecorators } from '@nestjs/common';
import { IsString, Matches, MinLength } from 'class-validator';

/**
 * Server-side password policy (RAP security §7 S10): ≥12 chars with upper, lower,
 * number, and symbol. Mirrors the frontend rule so the two never diverge; the
 * server is the authority.
 */
export function IsStrongPassword(): PropertyDecorator {
  return applyDecorators(
    IsString(),
    MinLength(12, { message: 'Use at least 12 characters' }),
    Matches(/[A-Z]/, { message: 'Include an uppercase letter' }),
    Matches(/[a-z]/, { message: 'Include a lowercase letter' }),
    Matches(/[0-9]/, { message: 'Include a number' }),
    Matches(/[^A-Za-z0-9]/, { message: 'Include a symbol' }),
  );
}
