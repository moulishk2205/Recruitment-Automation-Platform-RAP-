import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ForbiddenActionException, Permission } from '@rap/shared';
import { PERMISSIONS_KEY } from '../constants';
import { AuthenticatedUser } from '../interfaces';

/**
 * Grants access only when the authenticated user holds ALL permissions declared
 * by @RequirePermissions(). Routes with no permission metadata pass through
 * (authentication alone is sufficient).
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Permission[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;

    const request = context.switchToHttp().getRequest<{ user?: AuthenticatedUser }>();
    const user = request.user;
    if (!user) {
      throw new ForbiddenActionException('Authentication required.');
    }

    const held = new Set(user.permissions);
    const missing = required.filter((p) => !held.has(p));
    if (missing.length > 0) {
      throw new ForbiddenActionException(
        `Missing required permission(s): ${missing.join(', ')}.`,
      );
    }
    return true;
  }
}
