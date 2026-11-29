import { AppException, ErrorCode, Role } from '@rap/shared';
import { AuthService } from './auth.service';
import { LoginAttemptService } from './login-attempt.service';
import { MfaChallengeService } from './mfa-challenge.service';

function makeUser(overrides: Record<string, unknown> = {}) {
  return {
    id: 'usr-1',
    email: 'recruiter@spairotech.com',
    passwordHash: 'x',
    firstName: 'Riya',
    lastName: 'Recruiter',
    roles: [Role.RECRUITER],
    status: 'ACTIVE',
    organizationId: null,
    jobTitle: null,
    avatarUrl: null,
    phone: null,
    mfaEnabled: false,
    lastLoginAt: null,
    createdAt: 't',
    updatedAt: 't',
    ...overrides,
  };
}

function build(overrides: {
  verifyCredentials?: jest.Mock;
  findEntityById?: jest.Mock;
  isActive?: jest.Mock;
  user?: Record<string, unknown>;
} = {}) {
  const user = makeUser(overrides.user);
  const users = {
    verifyCredentials: overrides.verifyCredentials ?? jest.fn().mockResolvedValue(user),
    assertActive: jest.fn(),
    markLoggedIn: jest.fn().mockResolvedValue(undefined),
    findEntityById: overrides.findEntityById ?? jest.fn().mockResolvedValue(user),
  };
  const tokens = {
    signAccessToken: jest.fn().mockResolvedValue({ accessToken: 'acc', expiresIn: 900 }),
    signRefreshToken: jest
      .fn()
      .mockResolvedValue({ refreshToken: 'ref', jti: 'j1', family: 'f1', expiresIn: 1000 }),
    verifyRefreshToken: jest.fn().mockResolvedValue({ sub: 'usr-1', jti: 'j1', family: 'f1', type: 'refresh' }),
  };
  const refreshStore = {
    save: jest.fn().mockResolvedValue(undefined),
    isActive: overrides.isActive ?? jest.fn().mockResolvedValue(true),
    rotate: jest.fn().mockResolvedValue(undefined),
    revokeFamily: jest.fn().mockResolvedValue(undefined),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const config = { cookie: { name: 'rap_rt', domain: '', secure: false, sameSite: 'lax' } };
  const logger = { debug: jest.fn(), error: jest.fn() };
  const loginAttempts = new LoginAttemptService();
  const mfa = new MfaChallengeService();

  const service = new AuthService(
    users as never,
    tokens as never,
    refreshStore as never,
    audit as never,
    config as never,
    logger as never,
    loginAttempts,
    mfa,
  );
  return { service, users, tokens, refreshStore, audit, loginAttempts, mfa };
}

describe('AuthService', () => {
  it('logs in and returns the frontend-shaped response + refresh cookie', async () => {
    const { service, refreshStore, audit } = build();
    const result = await service.login({ email: 'a@b.com', password: 'b' });
    expect(result.response.tokens).toEqual({ accessToken: 'acc', expiresIn: 900, tokenType: 'Bearer' });
    expect(result.response.mfaRequired).toBe(false);
    expect(result.response.user.email).toBe('recruiter@spairotech.com');
    expect(result.refreshToken).toBe('ref');
    expect(refreshStore.save).toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'AUTH_LOGIN_SUCCESS' }));
  });

  it('rejects bad credentials with INVALID_CREDENTIALS and audits the failure', async () => {
    const { service, audit } = build({ verifyCredentials: jest.fn().mockResolvedValue(null) });
    await expect(service.login({ email: 'a@b.com', password: 'b' })).rejects.toMatchObject({
      code: ErrorCode.INVALID_CREDENTIALS,
    });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'AUTH_LOGIN_FAILURE' }));
  });

  it('locks the account after repeated failures (S3)', async () => {
    const { service } = build({ verifyCredentials: jest.fn().mockResolvedValue(null) });
    for (let i = 0; i < 5; i += 1) {
      await expect(service.login({ email: 'victim@b.com', password: 'x' })).rejects.toBeInstanceOf(AppException);
    }
    // 6th attempt is refused with ACCOUNT_LOCKED before credentials are checked.
    await expect(service.login({ email: 'victim@b.com', password: 'x' })).rejects.toMatchObject({
      code: ErrorCode.ACCOUNT_LOCKED,
    });
  });

  it('detects refresh-token reuse and revokes the whole family', async () => {
    const { service, refreshStore } = build({ isActive: jest.fn().mockResolvedValue(false) });
    await expect(service.refresh('sometoken')).rejects.toBeInstanceOf(AppException);
    expect(refreshStore.revokeFamily).toHaveBeenCalledWith('f1');
  });

  it('rotates the refresh token on a valid refresh', async () => {
    const { service, refreshStore } = build();
    const result = await service.refresh('sometoken');
    expect(result.response.accessToken).toBe('acc');
    expect(refreshStore.rotate).toHaveBeenCalled();
  });

  it('requires MFA for an mfa-enabled user, then issues the session on verify (S4)', async () => {
    const { service, mfa } = build({ user: { mfaEnabled: true } });
    const created = jest.spyOn(mfa, 'create');

    const login = await service.login({ email: 'admin@b.com', password: 'b' });
    expect(login.response.mfaRequired).toBe(true);
    expect(login.response.tokens).toBeNull();
    expect(login.response.mfaChallengeId).toEqual(expect.any(String));
    expect(login.refreshToken).toBeUndefined();

    const { challengeId, code } = created.mock.results[0].value as { challengeId: string; code: string };
    const verified = await service.mfaVerify({ challengeId, code });
    expect(verified.response.tokens).not.toBeNull();
    expect(verified.refreshToken).toBe('ref');
  });

  it('rejects an unknown MFA challenge with MFA_INVALID', async () => {
    const { service } = build();
    await expect(service.mfaVerify({ challengeId: 'nope', code: '000000' })).rejects.toMatchObject({
      code: ErrorCode.MFA_INVALID,
    });
  });
});
