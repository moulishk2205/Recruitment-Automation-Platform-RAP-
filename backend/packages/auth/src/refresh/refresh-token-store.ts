/**
 * Refresh-token rotation store (RAP §12: refresh token rotation design).
 *
 * Tracks the currently-active `jti` per token `family`. On each refresh the jti
 * rotates; presenting a retired jti signals theft/replay and revokes the whole
 * family.
 *
 * Intentionally NOT database-backed
 * ---------------------------------
 * This is the one repository with no Prisma implementation, and that is a
 * decision rather than an omission. The RAP_DB schema has no refresh-token
 * table, and it should not: these records are short-lived, write-heavy (every
 * refresh rotates one) and must expire on their own. Postgres is the wrong
 * store — it would take a row write per refresh per user and need a sweeper to
 * delete them.
 *
 * The correct production backing is Redis with a TTL, which is infrastructure
 * the database team owns. Until that exists this remains in-memory, with one
 * real consequence: a backend restart invalidates outstanding refresh tokens
 * and users must sign in again. Sessions are lost; no business data is.
 */
export interface StoredRefresh {
  family: string;
  jti: string;
  userId: string;
  /** Epoch millis. */
  expiresAt: number;
}

export interface RefreshTokenStore {
  save(record: StoredRefresh): Promise<void>;
  /** True when (family, jti) is the current active token and not expired. */
  isActive(family: string, jti: string): Promise<boolean>;
  /** Atomically replace the active jti for a family. */
  rotate(record: StoredRefresh): Promise<void>;
  /** Revoke every token in a family (logout / reuse detected). */
  revokeFamily(family: string): Promise<void>;
}

export const REFRESH_TOKEN_STORE = Symbol('REFRESH_TOKEN_STORE');
