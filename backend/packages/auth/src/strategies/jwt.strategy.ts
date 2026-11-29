import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { AppConfigService } from '@rap/config';
import { RequestContextStore } from '@rap/shared';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { AccessTokenPayload } from '../interfaces';
import { AuthenticatedUser } from '../interfaces';
import { resolvePermissions } from '../rbac/role-permissions';

/**
 * Validates the access token and materialises the authenticated principal.
 * Permissions are resolved from roles here so downstream guards/services read
 * `user.permissions` directly. Keeping the token role-only (no permission list)
 * matches the frontend's expectation and keeps the token small.
 */
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(config: AppConfigService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.jwt.accessSecret,
      issuer: config.jwt.issuer,
      audience: config.jwt.audience,
    });
  }

  validate(payload: AccessTokenPayload): AuthenticatedUser {
    const user: AuthenticatedUser = {
      id: payload.sub,
      email: payload.email,
      roles: payload.roles ?? [],
      permissions: resolvePermissions(payload.roles ?? []),
      organizationId: payload.organizationId ?? null,
    };
    // Enrich the ambient request context for logging / audit.
    RequestContextStore.set('userId', user.id);
    RequestContextStore.set('roles', user.roles);
    return user;
  }
}
