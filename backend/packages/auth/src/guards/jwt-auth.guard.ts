import { ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { AppException, ErrorCode } from '@rap/shared';
import { IS_PUBLIC_KEY } from '../constants';

/**
 * Global authentication guard. Enforces a valid access token on every route
 * except those marked @Public(). Emits a stable UNAUTHORIZED error so the
 * frontend's 401 refresh-and-replay flow triggers correctly.
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;
    return super.canActivate(context);
  }

  handleRequest<TUser>(err: unknown, user: TUser): TUser {
    if (err || !user) {
      throw new AppException(ErrorCode.UNAUTHORIZED, 'Authentication required.', {
        status: HttpStatus.UNAUTHORIZED,
        cause: err ?? undefined,
      });
    }
    return user;
  }
}
