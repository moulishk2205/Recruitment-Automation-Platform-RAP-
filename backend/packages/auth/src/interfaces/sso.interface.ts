import { Role } from '@rap/shared';

/**
 * Single sign-on / external identity provider (contract only).
 * Not fully implemented unless configured (RAP §5A).
 */
export interface SsoUserProfile {
  externalId: string;
  email: string;
  firstName?: string;
  lastName?: string;
  roles?: Role[];
}

export interface SsoProvider {
  readonly name: string;
  /** Build the provider authorize URL for the given state. */
  getAuthorizationUrl(state: string): string;
  /** Exchange an authorization code for a normalised user profile. */
  exchangeCode(code: string): Promise<SsoUserProfile>;
}
