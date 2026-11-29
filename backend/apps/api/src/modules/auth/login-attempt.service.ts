import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException, ErrorCode } from '@rap/shared';

interface AttemptRecord {
  failures: number;
  windowStart: number;
  lockedUntil: number;
  lockCount: number;
}

/**
 * Account lockout with exponential backoff (RAP security §7 S3).
 *
 * Tracks consecutive failed logins per email. After `MAX_FAILURES` within the
 * window the account is temporarily locked; repeated lockouts back off
 * exponentially. In-memory (dev); production backs this with Redis behind the
 * same shape. Complements the per-route throttle (S2): throttle limits request
 * rate by IP, lockout limits failures by account.
 */
@Injectable()
export class LoginAttemptService {
  private readonly attempts = new Map<string, AttemptRecord>();
  private readonly MAX_FAILURES = 5;
  private readonly WINDOW_MS = 15 * 60 * 1000;
  private readonly BASE_LOCK_MS = 15 * 60 * 1000;

  private key(email: string): string {
    return email.trim().toLowerCase();
  }

  /** Throws ACCOUNT_LOCKED (429) if the account is currently locked. */
  assertNotLocked(email: string): void {
    const record = this.attempts.get(this.key(email));
    if (record && record.lockedUntil > Date.now()) {
      const retryAfterSec = Math.ceil((record.lockedUntil - Date.now()) / 1000);
      throw new AppException(
        ErrorCode.ACCOUNT_LOCKED,
        `Too many failed attempts. Try again in ~${Math.ceil(retryAfterSec / 60)} minute(s).`,
        { status: HttpStatus.TOO_MANY_REQUESTS },
      );
    }
  }

  /** Record a failed attempt. Returns true if this failure triggered a lock. */
  recordFailure(email: string): boolean {
    const k = this.key(email);
    const now = Date.now();
    const record = this.attempts.get(k) ?? { failures: 0, windowStart: now, lockedUntil: 0, lockCount: 0 };

    if (now - record.windowStart > this.WINDOW_MS) {
      record.failures = 0;
      record.windowStart = now;
    }
    record.failures += 1;

    let locked = false;
    if (record.failures >= this.MAX_FAILURES) {
      record.lockCount += 1;
      record.lockedUntil = now + this.BASE_LOCK_MS * 2 ** (record.lockCount - 1);
      record.failures = 0;
      record.windowStart = now;
      locked = true;
    }
    this.attempts.set(k, record);
    return locked;
  }

  /** Clear on successful authentication. */
  reset(email: string): void {
    this.attempts.delete(this.key(email));
  }
}
