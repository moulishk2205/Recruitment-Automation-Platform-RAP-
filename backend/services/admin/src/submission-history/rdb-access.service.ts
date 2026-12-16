import { createHash } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { PASSWORD_HASHER, TokenService } from '@rap/auth';
import type { PasswordHasher } from '@rap/auth';
import {
  AppException,
  AUDIT_RECORDER,
  AuditAction,
  ErrorCode,
  type AuditRecorder,
  type Role,
} from '@rap/shared';

/** Purpose claim on the short-lived Requirement Database access pass. */
const RDB_ACCESS_PURPOSE = 'rdb_access';
/** How long one unlock lasts. */
export const RDB_ACCESS_TTL_SECONDS = 30 * 60;

export interface RdbActor {
  id: string;
  roles: readonly Role[];
}

/**
 * Second lock on the Requirement Database (RDB).
 *
 * Signing in proves who someone is; it does not prove they should see every
 * client and consultant on record. So the RDB also needs a passcode that only
 * the owners know. It is a bcrypt hash in RDB_PASSCODE_HASH, set straight on the
 * server and never in the repo, so it stays secret even if an account password
 * leaks. Unlocking gives the signed-in user a 30-minute pass, bound to that
 * user, which every data request must carry.
 *
 * Fails closed: with no RDB_PASSCODE_HASH set, nobody can unlock.
 */
@Injectable()
export class RdbAccessService {
  constructor(
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    private readonly tokens: TokenService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  private passcodeHash(): string | null {
    const hash = process.env.RDB_PASSCODE_HASH?.trim();
    return hash ? hash : null;
  }

  isConfigured(): boolean {
    return this.passcodeHash() !== null;
  }

  /**
   * The pass's purpose claim includes a fingerprint of the current passcode
   * hash, so setting a new passcode cancels every pass issued under the old one.
   */
  private purpose(hash: string): string {
    return `${RDB_ACCESS_PURPOSE}.${createHash('sha256').update(hash).digest('hex').slice(0, 16)}`;
  }

  async unlock(actor: RdbActor, passcode: string): Promise<{ accessToken: string; expiresAt: string }> {
    const hash = this.passcodeHash();
    if (!hash) {
      throw new AppException(
        ErrorCode.RDB_NOT_CONFIGURED,
        'The Requirement Database passcode has not been set up yet.',
        { status: HttpStatus.SERVICE_UNAVAILABLE },
      );
    }

    const ok = await this.hasher.compare(passcode, hash);
    await this.audit.record({
      action: ok ? AuditAction.RDB_UNLOCK_SUCCESS : AuditAction.RDB_UNLOCK_FAILURE,
      actorId: actor.id,
      actorRoles: [...actor.roles],
      success: ok,
    });
    if (!ok) {
      // 403, not 401: a 401 would make the client think the session expired.
      throw new AppException(ErrorCode.RDB_PASSCODE_INVALID, 'That passcode is not correct.', {
        status: HttpStatus.FORBIDDEN,
      });
    }

    const accessToken = await this.tokens.signActionToken(actor.id, this.purpose(hash), RDB_ACCESS_TTL_SECONDS);
    return {
      accessToken,
      expiresAt: new Date(Date.now() + RDB_ACCESS_TTL_SECONDS * 1000).toISOString(),
    };
  }

  /** Throws RDB_LOCKED unless `token` is a live pass issued to this same user. */
  async assertUnlocked(actor: RdbActor, token: string | undefined): Promise<void> {
    const locked = () =>
      new AppException(ErrorCode.RDB_LOCKED, 'Enter the Requirement Database passcode to continue.', {
        status: HttpStatus.FORBIDDEN,
      });
    const hash = this.passcodeHash();
    if (!hash || !token) throw locked();
    let sub: string;
    try {
      ({ sub } = await this.tokens.verifyActionToken(token, this.purpose(hash)));
    } catch {
      throw locked();
    }
    if (sub !== actor.id) throw locked();
  }

  async recordView(actor: RdbActor, rows: number): Promise<void> {
    await this.audit.record({
      action: AuditAction.RDB_VIEWED,
      actorId: actor.id,
      actorRoles: [...actor.roles],
      success: true,
      metadata: { rows },
    });
  }
}
