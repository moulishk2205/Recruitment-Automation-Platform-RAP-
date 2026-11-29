import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ForbiddenActionException, Role } from '@rap/shared';
import { ROLES_KEY } from '../constants';
import { AuthenticatedUser } from '../interfaces';

/**
 * Grants access when the user has AT LEAST ONE of the roles declared by
 * @RequireRoles(). Used for coarse flow gates (e.g. RM-only actions).
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;

    const request = context.switchToHttp().getRequest<{ user?: AuthenticatedUser }>();
    const user = request.user;
    if (!user) {
      throw new ForbiddenActionException('Authentication required.');
    }

    const has = user.roles.some((role) => required.includes(role));
    if (!has) {
      throw new ForbiddenActionException(
        `This action requires one of: ${required.join(', ')}.`,
      );
    }
    return true;
  }
}
