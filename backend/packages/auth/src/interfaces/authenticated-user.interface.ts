import { Permission, Role } from '@rap/shared';

/**
 * The authenticated principal attached to `request.user` after the JWT guard
 * runs. `permissions` is the effective, resolved permission set (from roles
 * plus any explicit per-user grants) so guards and services never re-derive it.
 */
export interface AuthenticatedUser {
  id: string;
  email: string;
  roles: Role[];
  permissions: Permission[];
  organizationId?: string | null;
}

/** Result of issuing a session — mirrors the frontend's authTokensSchema. */
export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  /** Access-token lifetime in seconds. */
  expiresIn: number;
  tokenType: 'Bearer';
}
