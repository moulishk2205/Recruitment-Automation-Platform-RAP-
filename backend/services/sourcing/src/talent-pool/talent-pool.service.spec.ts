import type { Candidate } from '@rap/candidate';
import { identityKey, TalentPoolService } from './talent-pool.service';

const REQS: Record<string, { reference: string; title: string }> = {
  'req-a': { reference: 'REQ-2026-0007', title: 'Senior Python Developer' },
  'req-b': { reference: 'REQ-2026-0008', title: 'Senior Java Developer' },
};

function row(id: string, patch: Partial<Candidate>): Candidate {
  return {
    id,
    requirementId: 'req-a',
    firstName: 'Priya',
    lastName: 'Nair',
    email: `${id}@sourced.local`,
    phone: null,
    headline: null,
    location: 'Austin, TX',
    skills: [],
    matchScore: 50,
    experienceYears: null,
    status: 'NEW',
    source: 'HACKER_NEWS',
    linkedin: null,
    sourceUrl: null,
    sourcedAt: null,
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...patch,
  } as unknown as Candidate;
}

function service(rows: Candidate[]) {
  const candidates = { list: async () => ({ items: rows, total: rows.length, page: 1, pageSize: rows.length }) };
  const requirements = { getEntity: async (id: string) => ({ id, ...REQS[id]! }) };
  return new TalentPoolService(candidates as never, requirements as never);
}

describe('talent pool identity', () => {
  it('prefers a real email, then the source page, and ignores placeholder addresses', () => {
    expect(identityKey(row('1', { email: 'Priya@Mail.com' }))).toBe('email:priya@mail.com');
    expect(identityKey(row('2', { sourceUrl: 'https://www.github.com/priya/' }))).toBe('url:github.com/priya');
    expect(identityKey(row('3', {}))).toBe('row:3');
  });
});

describe('TalentPoolService', () => {
  const rows = [
    row('a1', { email: 'priya@mail.com', requirementId: 'req-a', matchScore: 62, skills: ['Python'] }),
    row('b1', { email: 'priya@mail.com', requirementId: 'req-b', matchScore: 81, skills: ['Java', 'python'] }),
    row('a2', { firstName: 'devon', lastName: '', sourceUrl: 'https://github.com/devon', requirementId: 'req-a', source: 'GITHUB' as Candidate['source'] }),
  ];

  it('shows one entry per person with every requirement they match', async () => {
    const people = await service(rows).list();
    const priya = people.find((p) => p.email === 'priya@mail.com')!;

    expect(people).toHaveLength(2);
    expect(priya.candidateId).toBe('b1');
    expect(priya.matches.map((m) => [m.reference, m.matchScore])).toEqual([
      ['RQ-26-0000008', 81],
      ['RQ-26-0000007', 62],
    ]);
    // Skills merge across rows, de-duplicated without regard to case.
    expect(priya.skills).toEqual(['Python', 'Java']);
  });

  it('offers a requirement only the people not already on it, with their original source', async () => {
    const contexts = await service(rows).contextsFor('req-b');

    expect(contexts.map((c) => [c.id, c.originalSource, c.sourceUrl])).toEqual([
      ['a2', 'GITHUB', 'https://github.com/devon'],
    ]);
  });

  it('limits the pool to the chosen people for "Add to requirement"', async () => {
    expect(await service(rows).contextsFor('req-x', ['a2'])).toHaveLength(1);
  });
});
