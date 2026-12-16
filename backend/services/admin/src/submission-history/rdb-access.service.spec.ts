import type { PasswordHasher, TokenService } from '@rap/auth';
import { AppException, AuditAction, ErrorCode, Role, type AuditRecorder } from '@rap/shared';
import { RdbAccessService } from './rdb-access.service';

const admin = { id: 'usr-admin', roles: [Role.ADMIN] };
const owner = { id: 'usr-owner', roles: [Role.SUPER_ADMIN] };

function setup() {
  const hasher: PasswordHasher = {
    hash: async (p: string) => `hashed:${p}`,
    compare: async (p: string, h: string) => h === `hashed:${p}`,
  } as PasswordHasher;
  // A fake signer: the token encodes who and what it is for.
  const tokens = {
    signActionToken: async (sub: string, purpose: string) => `${purpose}|${sub}`,
    verifyActionToken: async (token: string, purpose: string) => {
      const [p, sub] = token.split('|');
      if (p !== purpose || !sub) throw new Error('bad token');
      return { sub };
    },
  } as unknown as TokenService;
  const events: { action: AuditAction; success?: boolean }[] = [];
  const audit: AuditRecorder = { record: async (e) => void events.push(e) } as AuditRecorder;
  return { service: new RdbAccessService(hasher, tokens, audit), events };
}

async function code(p: Promise<unknown>): Promise<string | undefined> {
  try {
    await p;
    return undefined;
  } catch (e) {
    return e instanceof AppException ? e.code : 'other';
  }
}

describe('RdbAccessService (Requirement Database lock)', () => {
  const original = process.env.RDB_PASSCODE_HASH;
  afterEach(() => {
    process.env.RDB_PASSCODE_HASH = original;
  });

  it('stays locked for everyone when no passcode is set', async () => {
    delete process.env.RDB_PASSCODE_HASH;
    const { service } = setup();
    expect(service.isConfigured()).toBe(false);
    expect(await code(service.unlock(admin, 'anything'))).toBe(ErrorCode.RDB_NOT_CONFIGURED);
    expect(await code(service.assertUnlocked(admin, 'rdb_access|usr-admin'))).toBe(ErrorCode.RDB_LOCKED);
  });

  it('rejects a wrong passcode and audits the attempt', async () => {
    process.env.RDB_PASSCODE_HASH = 'hashed:correct horse battery';
    const { service, events } = setup();
    expect(await code(service.unlock(admin, 'guess'))).toBe(ErrorCode.RDB_PASSCODE_INVALID);
    expect(events).toEqual([expect.objectContaining({ action: AuditAction.RDB_UNLOCK_FAILURE, success: false })]);
  });

  it('issues a pass that only works for the user who unlocked', async () => {
    process.env.RDB_PASSCODE_HASH = 'hashed:correct horse battery';
    const { service, events } = setup();
    const { accessToken, expiresAt } = await service.unlock(admin, 'correct horse battery');
    expect(new Date(expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(events[0]).toEqual(expect.objectContaining({ action: AuditAction.RDB_UNLOCK_SUCCESS }));

    await expect(service.assertUnlocked(admin, accessToken)).resolves.toBeUndefined();
    expect(await code(service.assertUnlocked(owner, accessToken))).toBe(ErrorCode.RDB_LOCKED);
    expect(await code(service.assertUnlocked(admin, undefined))).toBe(ErrorCode.RDB_LOCKED);
    // A token minted for another purpose (e.g. password reset) does not open the RDB.
    expect(await code(service.assertUnlocked(admin, 'pwd_reset|usr-admin'))).toBe(ErrorCode.RDB_LOCKED);
  });

  it('cancels open passes when the passcode is changed', async () => {
    process.env.RDB_PASSCODE_HASH = 'hashed:first passcode!';
    const { service } = setup();
    const { accessToken } = await service.unlock(admin, 'first passcode!');
    await expect(service.assertUnlocked(admin, accessToken)).resolves.toBeUndefined();

    process.env.RDB_PASSCODE_HASH = 'hashed:second passcode!';
    expect(await code(service.assertUnlocked(admin, accessToken))).toBe(ErrorCode.RDB_LOCKED);
  });
});
