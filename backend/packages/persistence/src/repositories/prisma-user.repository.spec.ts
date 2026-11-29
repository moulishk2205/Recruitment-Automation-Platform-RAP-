import type { PrismaService } from '../prisma.service';
import { PrismaUserRepository } from './prisma-user.repository';

/** A User row as Prisma returns it: DateTime columns are `Date`. */
function row(p: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'user-1',
    email: 'john.doe@acme.com',
    firstName: 'John',
    lastName: 'Doe',
    roles: ['RECRUITER'],
    status: 'ACTIVE',
    lastLoginAt: null,
    createdAt: new Date('2026-10-14T09:00:00.000Z'),
    updatedAt: new Date('2026-10-14T09:00:00.000Z'),
    deletedAt: null,
    ...p,
  };
}

/** Records what the repository asks Prisma for; no database involved. */
function makeRepo(found: Record<string, unknown> | null = row()) {
  const user = { findFirst: jest.fn().mockResolvedValue(found) };
  const repo = new PrismaUserRepository({ user } as unknown as PrismaService);
  return { repo, user };
}

describe('PrismaUserRepository — email lookups', () => {
  it('matches a login email literally, so `_` cannot stand in for `.`', async () => {
    const { repo, user } = makeRepo(null);
    expect(await repo.findByEmail('  John_Doe@Acme.com ')).toBeNull();

    expect(user.findFirst.mock.calls[0][0].where).toEqual({
      email: { equals: 'John\\_Doe@Acme.com', mode: 'insensitive' },
      deletedAt: null,
    });
  });

  it('matches `%` literally rather than as "any run of characters"', async () => {
    const { repo, user } = makeRepo(null);
    await repo.findByEmail('%@acme.com');

    expect(user.findFirst.mock.calls[0][0].where.email).toEqual({
      equals: '\\%@acme.com',
      mode: 'insensitive',
    });
  });

  it('leaves an ordinary address unchanged and maps the row to the domain', async () => {
    const { repo, user } = makeRepo();
    const found = await repo.findByEmail('John.Doe@acme.com');

    expect(user.findFirst.mock.calls[0][0].where.email).toEqual({
      equals: 'John.Doe@acme.com',
      mode: 'insensitive',
    });
    expect(found?.id).toBe('user-1');
    expect(found?.createdAt).toBe('2026-10-14T09:00:00.000Z');
  });

  it('checks registration uniqueness with the same literal match', async () => {
    const { repo, user } = makeRepo(null);
    expect(await repo.existsByEmail(' j_doe%1@acme.com')).toBe(false);

    expect(user.findFirst.mock.calls[0][0]).toEqual({
      where: {
        email: { equals: 'j\\_doe\\%1@acme.com', mode: 'insensitive' },
        deletedAt: null,
      },
      select: { id: true },
    });
  });

  it('reports an existing account when the literal match finds one', async () => {
    const { repo } = makeRepo({ id: 'user-1' });
    expect(await repo.existsByEmail('john.doe@acme.com')).toBe(true);
  });
});
