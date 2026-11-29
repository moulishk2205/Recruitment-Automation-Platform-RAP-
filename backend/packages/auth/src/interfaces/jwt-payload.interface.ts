import { Role } from '@rap/shared';

/** Claims embedded in the short-lived access token. */
export interface AccessTokenPayload {
  /** Subject — the user id. */
  sub: string;
  email: string;
  roles: Role[];
  type: 'access';
  organizationId?: string | null;
  iss?: string;
  aud?: string;
  iat?: number;
  exp?: number;
}

/**
 * Claims embedded in the long-lived refresh token.
 *
 * `jti` uniquely identifies this token so it can be revoked and rotated;
 * `family` groups a rotation lineage so reuse of a retired token can invalidate
 * the whole family (refresh-token rotation design, RAP §12).
 */
export interface RefreshTokenPayload {
  sub: string;
  jti: string;
  family: string;
  type: 'refresh';
  iss?: string;
  aud?: string;
  iat?: number;
  exp?: number;
}
