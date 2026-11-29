import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ForbiddenActionException, Permission } from '@rap/shared';
import { AuthenticatedUser } from '../interfaces';
import { PermissionsGuard } from './permissions.guard';

function contextFor(user?: Partial<AuthenticatedUser>): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
    getHandler: () => ({}),
    getClass: () => ({}),
  } as unknown as ExecutionContext;
}

function reflectorReturning(required: Permission[] | undefined): Reflector {
  return { getAllAndOverride: () => required } as unknown as Reflector;
}

describe('PermissionsGuard', () => {
  it('allows routes with no permission metadata', () => {
    const guard = new PermissionsGuard(reflectorReturning(undefined));
    expect(guard.canActivate(contextFor({ permissions: [] }))).toBe(true);
  });

  it('allows when the user holds every required permission', () => {
    const guard = new PermissionsGuard(reflectorReturning([Permission.USER_READ]));
    const ctx = contextFor({ permissions: [Permission.USER_READ, Permission.USER_MANAGE] });
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('rejects when a required permission is missing', () => {
    const guard = new PermissionsGuard(reflectorReturning([Permission.USER_MANAGE]));
    const ctx = contextFor({ permissions: [Permission.USER_READ] });
    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenActionException);
  });

  it('rejects when there is no authenticated user', () => {
    const guard = new PermissionsGuard(reflectorReturning([Permission.USER_READ]));
    expect(() => guard.canActivate(contextFor(undefined))).toThrow(ForbiddenActionException);
  });
});
