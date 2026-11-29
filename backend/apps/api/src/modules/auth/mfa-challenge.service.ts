import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException, ErrorCode, generateId } from '@rap/shared';

interface Challenge {
  userId: string;
  code: string;
  expiresAt: number;
  attempts: number;
}

/**
 * MFA challenge store (RAP security §7 S4).
 *
 * Issues a short-lived numeric challenge on login for MFA-enabled users and
 * verifies it on `POST /auth/mfa/verify`. In-memory (dev); a real deployment
 * binds a TOTP/SMS provider (the `MfaProvider` port already exists in
 * packages/auth). The generated code is logged in dev so the flow is testable.
 */
@Injectable()
export class MfaChallengeService {
  private readonly challenges = new Map<string, Challenge>();
  private readonly TTL_MS = 5 * 60 * 1000;
  private readonly MAX_ATTEMPTS = 5;

  /** Create a challenge; returns the id and the (dev-only) code. */
  create(userId: string): { challengeId: string; code: string } {
    const challengeId = generateId();
    const code = String(100000 + (Math.abs(hash(challengeId)) % 900000));
    this.challenges.set(challengeId, {
      userId,
      code,
      expiresAt: Date.now() + this.TTL_MS,
      attempts: 0,
    });
    return { challengeId, code };
  }

  /** Verify a code; returns the userId on success, throws MFA_INVALID otherwise. */
  verify(challengeId: string, code: string): string {
    const challenge = this.challenges.get(challengeId);
    if (!challenge || challenge.expiresAt < Date.now()) {
      this.challenges.delete(challengeId);
      throw new AppException(ErrorCode.MFA_INVALID, 'MFA challenge is invalid or expired.', {
        status: HttpStatus.UNAUTHORIZED,
      });
    }
    challenge.attempts += 1;
    if (challenge.attempts > this.MAX_ATTEMPTS) {
      this.challenges.delete(challengeId);
      throw new AppException(ErrorCode.MFA_INVALID, 'Too many MFA attempts.', {
        status: HttpStatus.UNAUTHORIZED,
      });
    }
    if (challenge.code !== code) {
      throw new AppException(ErrorCode.MFA_INVALID, 'Incorrect MFA code.', {
        status: HttpStatus.UNAUTHORIZED,
      });
    }
    this.challenges.delete(challengeId);
    return challenge.userId;
  }
}

/** Deterministic (non-crypto) hash — avoids Math.random for reproducibility. */
function hash(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i += 1) {
    h = (h << 5) - h + input.charCodeAt(i);
    h |= 0;
  }
  return h;
}
