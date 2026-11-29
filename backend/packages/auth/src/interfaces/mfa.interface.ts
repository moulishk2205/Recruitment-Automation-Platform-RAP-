/**
 * Multi-factor authentication provider (contract only).
 *
 * The RAP spec requires MFA to be contract-ready but not fully implement a
 * specific third-party unless configured. Implementations (TOTP, SMS OTP, an
 * external IdP) are provided later behind this token.
 */
export interface MfaChallenge {
  challengeId: string;
  /** Channel hint for the client, e.g. 'TOTP' | 'SMS' | 'EMAIL'. */
  method: string;
  expiresAt: string;
}

export interface MfaProvider {
  /** Whether MFA is required for the given user. */
  isRequired(userId: string): Promise<boolean>;
  /** Begin a challenge; returns an id the client echoes back on verify. */
  createChallenge(userId: string): Promise<MfaChallenge>;
  /** Verify a submitted code against an outstanding challenge. */
  verify(challengeId: string, code: string): Promise<boolean>;
}
