import type { Candidate } from '@rap/candidate';
import type { PrismaService } from '../prisma.service';
import { PrismaCandidateRepository } from './prisma-candidate.repository';

const HN_URL = 'https://news.ycombinator.com/item?id=41234567';
const HN_ENTRY = {
  source: 'HACKER_NEWS',
  sourceCandidateId: '41234567',
  sourceUrl: HN_URL,
  retrievedAt: '2026-10-14T09:00:00.000Z',
  method: 'PUBLIC_PAGE',
  evidence: 'Ask HN: Who wants to be hired? (October 2026), comment by jdoe',
};

/** A Candidate row as Prisma returns it: DateTime columns are `Date`, Json is raw. */
function row(p: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'cand-1',
    requirementId: 'req-1',
    firstName: 'jdoe',
    lastName: '',
    email: 'sourced-0123456789ab@sourced.local',
    source: 'HACKER_NEWS',
    linkedin: null,
    sourceUrl: HN_URL,
    sourcedAt: new Date('2026-10-14T09:00:00.000Z'),
    provenance: [HN_ENTRY],
    references: [],
    communicationPreferences: { email: true, sms: false },
    createdAt: new Date('2026-10-14T09:05:00.000Z'),
    updatedAt: new Date('2026-10-14T09:05:00.000Z'),
    deletedAt: null,
    ...p,
  };
}

/** Records what the repository asks Prisma for; no database involved. */
function makeRepo(found: Record<string, unknown> | null = row()) {
  const candidate = {
    findFirst: jest.fn().mockResolvedValue(found),
    create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...data })),
    update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...row(), ...data })),
  };
  const repo = new PrismaCandidateRepository({ candidate } as unknown as PrismaService);
  return { repo, candidate };
}

describe('PrismaCandidateRepository — provenance columns', () => {
  it('maps sourcedAt to an ISO string and keeps provenance as an array', async () => {
    const { repo } = makeRepo();
    const c = await repo.findById('cand-1');

    expect(c?.sourceUrl).toBe(HN_URL);
    expect(c?.sourcedAt).toBe('2026-10-14T09:00:00.000Z');
    expect(c?.provenance).toEqual([HN_ENTRY]);
  });

  it('returns sourcedAt null and provenance [] for a row without them', async () => {
    const { repo } = makeRepo(row({ sourceUrl: null, sourcedAt: null, provenance: {} }));
    const c = await repo.findById('cand-1');

    expect(c?.sourcedAt).toBeNull();
    expect(c?.provenance).toEqual([]);
  });

  it('writes sourcedAt as a Date and provenance as Json on create and update', async () => {
    const { repo, candidate } = makeRepo();
    const domain = (await repo.findById('cand-1')) as Candidate;

    await repo.create(domain);
    const created = candidate.create.mock.calls[0][0].data;
    expect(created.sourcedAt).toEqual(new Date('2026-10-14T09:00:00.000Z'));
    expect(created.provenance).toEqual([HN_ENTRY]);

    await repo.update('cand-1', { sourcedAt: '2026-10-15T09:00:00.000Z' });
    expect(candidate.update.mock.calls[0][0].data.sourcedAt).toEqual(
      new Date('2026-10-15T09:00:00.000Z'),
    );
  });

  it('dedupes on sourceUrl and (source, sourceCandidateId) via jsonb containment', async () => {
    const { repo, candidate } = makeRepo();
    await repo.findDuplicateInRequirement('req-1', {
      sourceUrls: [HN_URL],
      sourceIds: [{ source: 'HACKER_NEWS', sourceCandidateId: '41234567' }],
    });

    const where = candidate.findFirst.mock.calls[0][0].where;
    expect(where.requirementId).toBe('req-1');
    expect(where.deletedAt).toBeNull();
    expect(where.OR).toEqual([
      { sourceUrl: { equals: HN_URL, mode: 'insensitive' } },
      { provenance: { array_contains: [{ sourceUrl: HN_URL }] } },
      {
        provenance: {
          array_contains: [{ source: 'HACKER_NEWS', sourceCandidateId: '41234567' }],
        },
      },
    ]);
  });

  it('matches email / linkedin / sourceUrl literally, not as LIKE patterns', async () => {
    const { repo, candidate } = makeRepo();
    await repo.findDuplicateInRequirement('req-1', {
      email: 'john_doe@acme.com',
      linkedin: 'https://www.linkedin.com/in/jos%C3%A9',
      sourceUrls: ['https://example.org/a_b'],
    });

    const or = candidate.findFirst.mock.calls[0][0].where.OR;
    expect(or[0]).toEqual({ email: { equals: 'john\\_doe@acme.com', mode: 'insensitive' } });
    expect(or[1]).toEqual({
      linkedin: { equals: 'https://www.linkedin.com/in/jos\\%C3\\%A9', mode: 'insensitive' },
    });
    expect(or[2]).toEqual({
      sourceUrl: { equals: 'https://example.org/a\\_b', mode: 'insensitive' },
    });
    // Json containment is already exact and takes the raw value.
    expect(or[3]).toEqual({
      provenance: { array_contains: [{ sourceUrl: 'https://example.org/a_b' }] },
    });
  });

  it('does not query when there is no identity key at all', async () => {
    const { repo, candidate } = makeRepo();
    expect(
      await repo.findDuplicateInRequirement('req-1', { sourceUrls: [], sourceIds: [] }),
    ).toBeNull();
    expect(candidate.findFirst).not.toHaveBeenCalled();
  });
});
