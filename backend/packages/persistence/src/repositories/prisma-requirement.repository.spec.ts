import type { PrismaService } from '../prisma.service';
import { PrismaRequirementRepository } from './prisma-requirement.repository';

/** A Requirement row as Prisma returns it: DateTime columns are `Date`. */
function row(p: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'req-1',
    reference: 'RQ-26-0000001',
    title: 'Senior Java Developer',
    targetCloseDate: null,
    createdAt: new Date('2026-10-14T09:00:00.000Z'),
    updatedAt: new Date('2026-10-14T09:00:00.000Z'),
    ...p,
  };
}

/** Records what the repository asks Prisma for; no database involved. */
function makeRepo(found: Record<string, unknown> | null = row()) {
  const requirement = { findFirst: jest.fn().mockResolvedValue(found) };
  const repo = new PrismaRequirementRepository({ requirement } as unknown as PrismaService);
  return { repo, requirement };
}

describe('PrismaRequirementRepository — findByReference', () => {
  it('matches `%` literally, so a bare wildcard cannot resolve some other requirement', async () => {
    const { repo, requirement } = makeRepo(null);
    expect(await repo.findByReference('%')).toBeNull();

    expect(requirement.findFirst.mock.calls[0][0].where).toEqual({
      reference: { equals: '\\%', mode: 'insensitive' },
    });
  });

  it('matches `_` literally rather than as "any single character"', async () => {
    const { repo, requirement } = makeRepo(null);
    await repo.findByReference('rq_26_0000001');

    expect(requirement.findFirst.mock.calls[0][0].where.reference).toEqual({
      equals: 'rq\\_26\\_0000001',
      mode: 'insensitive',
    });
  });

  it('leaves an ordinary REQ_ID unchanged and maps the row to the domain', async () => {
    const { repo, requirement } = makeRepo();
    const found = await repo.findByReference('rq-26-0000001');

    expect(requirement.findFirst.mock.calls[0][0].where.reference).toEqual({
      equals: 'rq-26-0000001',
      mode: 'insensitive',
    });
    expect(found?.id).toBe('req-1');
    expect(found?.createdAt).toBe('2026-10-14T09:00:00.000Z');
    expect(found?.targetCloseDate).toBeNull();
  });
});
