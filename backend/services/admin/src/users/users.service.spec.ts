import { AuditRecorder, ConflictException, Role } from '@rap/shared';
import { PasswordHasher } from '@rap/auth';
import { InMemoryUserRepository } from './adapters/in-memory-user.repository';
import { UsersService } from './users.service';

/** Deterministic fake hasher — avoids bcrypt cost in unit tests. */
const fakeHasher: PasswordHasher = {
  hash: async (p) => `h:${p}`,
  compare: async (p, h) => h === `h:${p}`,
  needsRehash: () => false,
};

describe('UsersService', () => {
  let service: UsersService;
  let audit: { record: jest.Mock };

  beforeEach(() => {
    audit = { record: jest.fn().mockResolvedValue(undefined) };
    service = new UsersService(
      new InMemoryUserRepository(),
      fakeHasher,
      audit as unknown as AuditRecorder,
    );
  });

  const dto = {
    email: 'jane.doe@spairotech.com',
    password: 'Sup3rSecret!!',
    firstName: 'Jane',
    lastName: 'Doe',
    roles: [Role.RECRUITER],
  };

  it('creates a user, hashes the password, and emits USER_CREATED', async () => {
    const view = await service.create(dto);
    expect(view.email).toBe('jane.doe@spairotech.com');
    expect((view as unknown as Record<string, unknown>).passwordHash).toBeUndefined();
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'USER_CREATED', targetId: view.id }),
    );
  });

  it('rejects a duplicate email with a conflict', async () => {
    await service.create(dto);
    await expect(service.create(dto)).rejects.toBeInstanceOf(ConflictException);
  });

  it('verifies correct credentials and rejects wrong ones', async () => {
    await service.create(dto);
    await expect(service.verifyCredentials(dto.email, dto.password)).resolves.not.toBeNull();
    await expect(service.verifyCredentials(dto.email, 'wrong')).resolves.toBeNull();
  });

  it('assigns roles and emits USER_ROLE_CHANGED', async () => {
    const created = await service.create(dto);
    const updated = await service.assignRoles(created.id, [Role.RESOURCE_MANAGER]);
    expect(updated.roles).toEqual([Role.RESOURCE_MANAGER]);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'USER_ROLE_CHANGED' }),
    );
  });

  it('deactivates an account and blocks it via assertActive', async () => {
    const created = await service.create(dto);
    await service.setStatus(created.id, false);
    const entity = await service.findEntityById(created.id);
    expect(entity?.status).toBe('DISABLED');
    expect(() => service.assertActive(entity!)).toThrow(ConflictException);
  });
});
