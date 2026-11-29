/**
 * Password hashing abstraction. Domain code depends on this token, never on a
 * concrete crypto library, so the algorithm can be swapped without touching
 * callers (RAP: password hash provider abstraction).
 */
export interface PasswordHasher {
  hash(plain: string): Promise<string>;
  compare(plain: string, hash: string): Promise<boolean>;
  /** True when a stored hash should be re-hashed (cost factor changed). */
  needsRehash(hash: string): boolean;
}
