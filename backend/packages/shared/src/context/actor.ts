/**
 * Minimal principal shape passed into application services for audit
 * attribution. Kept in shared (not auth) so domain services can accept an actor
 * without depending on the auth package's richer AuthenticatedUser type.
 */
export interface AuthenticatedActor {
  id: string;
  email?: string;
  roles?: string[];
}
