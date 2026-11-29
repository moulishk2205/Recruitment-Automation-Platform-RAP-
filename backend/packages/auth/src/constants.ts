/** Reflector metadata keys for the auth decorators. */
export const IS_PUBLIC_KEY = 'rap:isPublic';
export const PERMISSIONS_KEY = 'rap:permissions';
export const ROLES_KEY = 'rap:roles';

/** DI injection tokens for pluggable auth providers. */
export const PASSWORD_HASHER = Symbol('PASSWORD_HASHER');
export const MFA_PROVIDER = Symbol('MFA_PROVIDER');
export const SSO_PROVIDER = Symbol('SSO_PROVIDER');

/** Token type discriminator embedded in JWTs. */
export const TOKEN_TYPE = {
  ACCESS: 'access',
  REFRESH: 'refresh',
} as const;

export type TokenType = (typeof TOKEN_TYPE)[keyof typeof TOKEN_TYPE];
