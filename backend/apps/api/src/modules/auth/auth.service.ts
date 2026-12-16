import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  REFRESH_TOKEN_STORE,
  RefreshTokenStore,
  TokenService,
} from '@rap/auth';
import { AppConfigService } from '@rap/config';
import { RapLogger } from '@rap/logger';
import { AuthUserView, toAuthUserView, UsersService } from '@rap/admin';
import {
  AppException,
  AUDIT_RECORDER,
  AuditAction,
  AuditRecorder,
  ErrorCode,
} from '@rap/shared';
import { LoginDto } from './dto/login.dto';
import { ChangePasswordDto, ForgotPasswordDto, MfaVerifyDto, ResetPasswordDto } from './dto/password.dto';
import { LoginAttemptService } from './login-attempt.service';
import { MfaChallengeService } from './mfa-challenge.service';
import type { User } from '@rap/admin';

interface TokensBody {
  accessToken: string;
  expiresIn: number;
  tokenType: 'Bearer';
}

interface LoginResponseBody {
  user: AuthUserView;
  /** Null when `mfaRequired` — the session is issued only after MFA verify. */
  tokens: TokensBody | null;
  mfaRequired: boolean;
  mfaChallengeId: string | null;
}

/** A response plus the refresh token the controller must set as a cookie. */
export interface WithRefreshCookie<T> {
  response: T;
  /** Absent when MFA is still pending (no session issued yet). */
  refreshToken?: string;
  refreshMaxAgeMs: number;
}

const PWD_RESET_PURPOSE = 'pwd_reset';
const PWD_RESET_TTL = 900; // 15 minutes

/**
 * Session orchestration (RAP §8 /auth). Verifies credentials via UsersService,
 * issues access + rotating refresh tokens, and emits audit events. The refresh
 * token is returned to the controller, which sets it as an httpOnly cookie —
 * it never appears in a response body (matches the frontend contract).
 */
@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly tokens: TokenService,
    @Inject(REFRESH_TOKEN_STORE) private readonly refreshStore: RefreshTokenStore,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    private readonly config: AppConfigService,
    private readonly logger: RapLogger,
    private readonly loginAttempts: LoginAttemptService,
    private readonly mfa: MfaChallengeService,
  ) {}

  async login(dto: LoginDto): Promise<WithRefreshCookie<LoginResponseBody>> {
    // S3: refuse before verifying credentials if the account is locked out.
    this.loginAttempts.assertNotLocked(dto.email);

    const user = await this.users.verifyCredentials(dto.email, dto.password);
    if (!user) {
      const locked = this.loginAttempts.recordFailure(dto.email);
      await this.audit.record({
        action: AuditAction.AUTH_LOGIN_FAILURE,
        actorId: null,
        success: false,
        metadata: { email: dto.email, locked },
      });
      throw new AppException(ErrorCode.INVALID_CREDENTIALS, 'Invalid email or password.', {
        status: HttpStatus.UNAUTHORIZED,
      });
    }
    this.users.assertActive(user);
    this.loginAttempts.reset(dto.email);

    // S4: MFA-enabled users must complete a challenge before a session is issued.
    if (this.requiresMfa(user)) {
      const { challengeId, code } = this.mfa.create(user.id);
      this.logger.debug(
        `MFA challenge for ${user.email}: code (dev only) ${code}`,
        'AuthService',
      );
      await this.audit.record({
        action: AuditAction.AUTH_LOGIN_SUCCESS,
        actorId: user.id,
        actorRoles: user.roles,
        success: true,
        metadata: { stage: 'mfa_challenge_issued' },
      });
      return {
        response: {
          user: toAuthUserView(user),
          tokens: null,
          mfaRequired: true,
          mfaChallengeId: challengeId,
        },
        refreshMaxAgeMs: 0,
      };
    }

    return this.issueSession(user, { stage: 'password' });
  }

  /** MFA is opt-in per user (`mfaEnabled`); set it on ADMIN/SUPER_ADMIN to enforce. */
  private requiresMfa(user: User): boolean {
    return user.mfaEnabled === true;
  }

  /** Issue a full session (access + rotating refresh) — shared by login and mfaVerify. */
  private async issueSession(
    user: User,
    meta: Record<string, unknown>,
  ): Promise<WithRefreshCookie<LoginResponseBody>> {
    const { accessToken, expiresIn } = await this.tokens.signAccessToken({
      id: user.id,
      email: user.email,
      roles: user.roles,
      organizationId: user.organizationId,
    });
    const refresh = await this.tokens.signRefreshToken(user.id);
    await this.refreshStore.save({
      family: refresh.family,
      jti: refresh.jti,
      userId: user.id,
      expiresAt: Date.now() + refresh.expiresIn * 1000,
    });
    await this.users.markLoggedIn(user.id);
    await this.audit.record({
      action: AuditAction.AUTH_LOGIN_SUCCESS,
      actorId: user.id,
      actorRoles: user.roles,
      success: true,
      metadata: meta,
    });

    return {
      response: {
        user: toAuthUserView(user),
        tokens: { accessToken, expiresIn, tokenType: 'Bearer' },
        mfaRequired: false,
        mfaChallengeId: null,
      },
      refreshToken: refresh.refreshToken,
      refreshMaxAgeMs: refresh.expiresIn * 1000,
    };
  }

  async refresh(token: string | undefined): Promise<WithRefreshCookie<TokensBody>> {
    if (!token) {
      throw new AppException(ErrorCode.REFRESH_TOKEN_INVALID, 'No refresh token provided.', {
        status: HttpStatus.UNAUTHORIZED,
      });
    }
    const payload = await this.tokens.verifyRefreshToken(token);

    const active = await this.refreshStore.isActive(payload.family, payload.jti);
    if (!active) {
      // Reuse of a retired token — revoke the whole lineage.
      await this.refreshStore.revokeFamily(payload.family);
      throw new AppException(ErrorCode.REFRESH_TOKEN_INVALID, 'Refresh token is no longer valid.', {
        status: HttpStatus.UNAUTHORIZED,
      });
    }

    const user = await this.users.findEntityById(payload.sub);
    if (!user) {
      await this.refreshStore.revokeFamily(payload.family);
      throw new AppException(ErrorCode.REFRESH_TOKEN_INVALID, 'Session is no longer valid.', {
        status: HttpStatus.UNAUTHORIZED,
      });
    }
    this.users.assertActive(user);

    const rotated = await this.tokens.signRefreshToken(user.id, { family: payload.family });
    await this.refreshStore.rotate({
      family: payload.family,
      jti: rotated.jti,
      userId: user.id,
      expiresAt: Date.now() + rotated.expiresIn * 1000,
    });
    const { accessToken, expiresIn } = await this.tokens.signAccessToken({
      id: user.id,
      email: user.email,
      roles: user.roles,
      organizationId: user.organizationId,
    });
    await this.audit.record({ action: AuditAction.AUTH_TOKEN_REFRESH, actorId: user.id });

    return {
      response: { accessToken, expiresIn, tokenType: 'Bearer' },
      refreshToken: rotated.refreshToken,
      refreshMaxAgeMs: rotated.expiresIn * 1000,
    };
  }

  async logout(token: string | undefined, actorId?: string): Promise<void> {
    if (token) {
      try {
        const payload = await this.tokens.verifyRefreshToken(token);
        await this.refreshStore.revokeFamily(payload.family);
      } catch {
        // Already invalid — nothing to revoke.
      }
    }
    await this.audit.record({ action: AuditAction.AUTH_LOGOUT, actorId: actorId ?? null });
  }

  async me(userId: string): Promise<AuthUserView> {
    const user = await this.users.findEntityById(userId);
    if (!user) {
      throw new AppException(ErrorCode.UNAUTHORIZED, 'Session user not found.', {
        status: HttpStatus.UNAUTHORIZED,
      });
    }
    return toAuthUserView(user);
  }

  /** Always resolves — never reveals whether an email exists. */
  async forgotPassword(dto: ForgotPasswordDto): Promise<void> {
    const user = await this.users.findByEmail(dto.email);
    if (user) {
      const resetToken = await this.tokens.signActionToken(user.id, PWD_RESET_PURPOSE, PWD_RESET_TTL);
      // Delivery is owned by packages/notifications (Phase 5). In dev we log the
      // token so the reset flow is testable; it is NEVER returned in the body.
      this.logger.debug(
        `Password reset requested for ${dto.email}; reset token (dev only): ${resetToken}`,
        'AuthService',
      );
      await this.audit.record({
        action: AuditAction.AUTH_PASSWORD_RESET,
        actorId: user.id,
        metadata: { stage: 'requested' },
      });
    }
  }

  async resetPassword(dto: ResetPasswordDto): Promise<void> {
    const { sub } = await this.tokens.verifyActionToken(dto.token, PWD_RESET_PURPOSE);
    await this.users.setPassword(sub, dto.password);
    await this.audit.record({
      action: AuditAction.AUTH_PASSWORD_RESET,
      actorId: sub,
      metadata: { stage: 'completed' },
    });
  }

  /**
   * Signed-in password change. Requires the current password, so a stolen
   * access token alone cannot take over the account.
   */
  async changePassword(userId: string, dto: ChangePasswordDto): Promise<void> {
    const user = await this.users.findEntityById(userId);
    const ok = user ? await this.users.verifyCredentials(user.email, dto.currentPassword) : null;
    if (!user || !ok) {
      await this.audit.record({
        action: AuditAction.AUTH_PASSWORD_CHANGED,
        actorId: userId,
        success: false,
        metadata: { reason: 'wrong_current_password' },
      });
      // 400, not 401: a 401 would make the client think the session expired.
      throw new AppException(ErrorCode.INVALID_CREDENTIALS, 'Your current password is not correct.', {
        status: HttpStatus.BAD_REQUEST,
      });
    }
    if (dto.currentPassword === dto.newPassword) {
      throw new AppException(ErrorCode.PASSWORD_POLICY, 'Choose a password you have not used here before.', {
        status: HttpStatus.BAD_REQUEST,
      });
    }
    await this.users.setPassword(userId, dto.newPassword);
    await this.audit.record({ action: AuditAction.AUTH_PASSWORD_CHANGED, actorId: userId, success: true });
  }

  /** Verify an MFA challenge and, on success, issue the session (S4). */
  async mfaVerify(dto: MfaVerifyDto): Promise<WithRefreshCookie<LoginResponseBody>> {
    const userId = this.mfa.verify(dto.challengeId, dto.code);
    const user = await this.users.findEntityById(userId);
    if (!user) {
      throw new AppException(ErrorCode.MFA_INVALID, 'MFA challenge is invalid or expired.', {
        status: HttpStatus.UNAUTHORIZED,
      });
    }
    this.users.assertActive(user);
    return this.issueSession(user, { stage: 'mfa' });
  }

  /** Cookie options for the refresh token (httpOnly, SameSite, secure). */
  buildCookieOptions(maxAgeMs: number) {
    const { cookie } = this.config;
    return {
      httpOnly: true,
      secure: cookie.secure,
      sameSite: cookie.sameSite,
      domain: cookie.domain || undefined,
      path: '/',
      maxAge: maxAgeMs,
    };
  }
}
