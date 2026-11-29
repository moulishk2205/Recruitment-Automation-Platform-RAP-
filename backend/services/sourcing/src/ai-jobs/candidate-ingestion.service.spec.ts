import type { Candidate, CandidateIdentityKeys, CandidateRepository } from '@rap/candidate';
import { CandidateIngestionService, RankedCandidatePayload } from './candidate-ingestion.service';

/** Minimal in-memory CandidateRepository covering the methods ingestion uses. */
class FakeCandidateRepo {
  store: Candidate[] = [];
  /** Set to make `create` throw, to prove one bad row does not lose the batch. */
  failOn: string | null = null;

  async create(c: Candidate): Promise<Candidate> {
    if (this.failOn && c.firstName === this.failOn) {
      throw new TypeError('simulated persistence failure');
    }
    this.store.push(c);
    return c;
  }
  async update(id: string, patch: Partial<Candidate>): Promise<Candidate | null> {
    const c = this.store.find((x) => x.id === id);
    if (!c) return null;
    Object.assign(c, patch);
    return c;
  }
  async findDuplicateInRequirement(
    requirementId: string,
    keys: CandidateIdentityKeys,
  ): Promise<Candidate | null> {
    return (
      this.store.find(
        (c) =>
          c.requirementId === requirementId &&
          ((!!keys.email && c.email === keys.email) ||
            (!!keys.linkedin && c.linkedin === keys.linkedin) ||
            (!!keys.phone && c.phone === keys.phone) ||
            (keys.sourceUrls ?? []).some(
              (u) => c.sourceUrl === u || (c.provenance ?? []).some((p) => p.sourceUrl === u),
            ) ||
            (keys.sourceIds ?? []).some((id) =>
              (c.provenance ?? []).some(
                (p) => p.source === id.source && p.sourceCandidateId === id.sourceCandidateId,
              ),
            )),
      ) ?? null
    );
  }
  // Unused by ingestion — present to satisfy the interface via the cast below.
  async findById() {
    return null;
  }
  async findByEmail() {
    return null;
  }
  async delete() {
    return false;
  }
  async list() {
    return { items: [], total: 0, page: 1, pageSize: 20 };
  }
  async findManyByIds() {
    return [];
  }
  async findByRequirement(requirementId: string) {
    return this.store.filter((c) => c.requirementId === requirementId);
  }
}

function makeService() {
  const repo = new FakeCandidateRepo();
  const service = new CandidateIngestionService(repo as unknown as CandidateRepository);
  return { service, repo };
}

const RANKED: RankedCandidatePayload[] = [
  {
    rank: 1,
    fullName: 'Jane Doe',
    email: 'Jane.Doe@Acme.com',
    linkedin: 'https://linkedin.com/in/jane-doe',
    location: 'Dallas, TX',
    currentCompany: 'Acme',
    currentDesignation: 'Senior Java Engineer',
    skills: ['Java', 'Spring Boot'],
    finalScore: 93.4,
    source: 'LINKEDIN',
  },
  {
    rank: 2,
    fullName: 'John Smith', // no email
    linkedin: 'https://linkedin.com/in/john-smith',
    location: 'Austin, TX',
    skills: ['Java'],
    finalScore: 82.7,
    source: 'PDL',
  },
];

const REQ = 'req-uuid-1';

describe('CandidateIngestionService', () => {
  it('persists ranked candidates scoped to the requirement', async () => {
    const { service, repo } = makeService();
    const res = await service.ingest(REQ, RANKED, 'usr-recruiter');

    expect(res.created).toBe(2);
    expect(res.updated).toBe(0);
    expect(res.failed).toBe(0);
    expect(repo.store).toHaveLength(2);

    const jane = repo.store.find((c) => c.firstName === 'Jane')!;
    expect(jane.requirementId).toBe(REQ);
    expect(jane.email).toBe('jane.doe@acme.com'); // lowercased real email
    expect(jane.lastName).toBe('Doe');
    expect(jane.matchScore).toBe(93); // finalScore rounded
    expect(jane.skills).toEqual(['Java', 'Spring Boot']);
    expect(jane.status).toBe('NEW');
    expect(jane.ownerId).toBe('usr-recruiter');
    // headline falls back to the current designation the agents now send.
    expect(jane.headline).toBe('Senior Java Engineer');
    expect(jane.linkedin).toBe('https://linkedin.com/in/jane-doe');
    // Provenance is kept so a recruiter can see which source surfaced them.
    expect(jane.source).toBe('LINKEDIN');

    const john = repo.store.find((c) => c.firstName === 'John')!;
    // No real email -> stable synthetic placeholder, never an invented address.
    expect(john.email).toMatch(/^sourced-[0-9a-f]{12}@sourced\.local$/);
    expect(john.matchScore).toBe(83);
    // 'PDL' is not a CandidateSource: the column stays null rather than holding it.
    expect(john.source).toBeNull();
    // An older payload with no provenance still gets the columns' empty values.
    expect(jane.sourceUrl).toBeNull();
    expect(jane.sourcedAt).toBeNull();
    expect(jane.provenance).toEqual([]);
  });

  it('is idempotent — re-running the same run creates no duplicates', async () => {
    const { service, repo } = makeService();
    await service.ingest(REQ, RANKED);
    const second = await service.ingest(REQ, RANKED);

    expect(second.created).toBe(0);
    expect(second.updated).toBe(2);
    expect(repo.store).toHaveLength(2);
  });

  it('matches a contact-less profile on re-run via its stable placeholder email', async () => {
    const { service, repo } = makeService();
    // Only the email is a usable key: drop the linkedin URL so the placeholder
    // is the sole thing that can identify this person on the second run.
    const noContact = [{ ...RANKED[1], linkedin: null }];
    await service.ingest(REQ, noContact);
    const second = await service.ingest(REQ, noContact);

    expect(second.created).toBe(0);
    expect(second.updated).toBe(1);
    expect(repo.store).toHaveLength(1);
  });

  it('dedupes by linkedin even when the email differs', async () => {
    const { service, repo } = makeService();
    await service.ingest(REQ, [RANKED[0]]);
    const again = await service.ingest(REQ, [
      { ...RANKED[0], email: 'different@acme.com' }, // same linkedin
    ]);
    expect(again.created).toBe(0);
    expect(again.updated).toBe(1);
    expect(repo.store).toHaveLength(1);
  });

  it('refreshes an existing row without blanking fields the run did not learn', async () => {
    const { service, repo } = makeService();
    await service.ingest(REQ, [RANKED[0]]);
    expect(repo.store[0].matchScore).toBe(93);

    await service.ingest(REQ, [{ ...RANKED[0], finalScore: 71, skills: [], location: null }]);
    expect(repo.store[0].matchScore).toBe(71); // refreshed
    expect(repo.store[0].skills).toEqual(['Java', 'Spring Boot']); // not blanked
    expect(repo.store[0].location).toBe('Dallas, TX'); // not blanked
  });

  it('accepts the older payload shape (profileUrl / totalExperience)', async () => {
    const { service, repo } = makeService();
    await service.ingest(REQ, [
      {
        fullName: 'Older Payload',
        profileUrl: 'https://linkedin.com/in/older',
        totalExperience: 7,
        matchScore: 64,
      },
    ]);
    expect(repo.store[0].linkedin).toBe('https://linkedin.com/in/older');
    expect(repo.store[0].experienceYears).toBe(7);
    expect(repo.store[0].matchScore).toBe(64);
  });

  it('clamps an out-of-range score instead of storing it', async () => {
    const { service, repo } = makeService();
    await service.ingest(REQ, [{ fullName: 'Over Scored', finalScore: 142 }]);
    expect(repo.store[0].matchScore).toBe(100);
  });

  it('never persists synthetic candidates from the mock provider', async () => {
    const { service, repo } = makeService();
    const res = await service.ingest(REQ, [
      { fullName: 'Mock One', email: 'mock.one@example.com' },
      { fullName: 'Mock Two', source: 'MOCK', email: 'mock.two@acme.com' },
      RANKED[0],
    ]);
    expect(res.skippedSynthetic).toBe(2);
    expect(res.created).toBe(1);
    expect(repo.store).toHaveLength(1);
    expect(repo.store[0].firstName).toBe('Jane');
  });

  it('skips a row with neither a name nor an email', async () => {
    const { service, repo } = makeService();
    const res = await service.ingest(REQ, [{ location: 'Dallas, TX' }]);
    expect(res.created).toBe(0);
    expect(res.skippedUnusable).toBe(1);
    expect(repo.store).toHaveLength(0);
  });

  it('one failing row does not lose the rest of the shortlist', async () => {
    const { service, repo } = makeService();
    repo.failOn = 'John';
    const res = await service.ingest(REQ, RANKED);

    expect(res.failed).toBe(1);
    expect(res.created).toBe(1);
    expect(repo.store).toHaveLength(1);
    expect(repo.store[0].firstName).toBe('Jane');
  });

  it('scopes candidates so different requirements do not collide', async () => {
    const { service, repo } = makeService();
    await service.ingest('req-A', [RANKED[0]]);
    await service.ingest('req-B', [RANKED[0]]); // same person, different req
    expect(repo.store).toHaveLength(2);
    expect(repo.store.map((c) => c.requirementId).sort()).toEqual(['req-A', 'req-B']);
  });
});

// ---- Provenance (Hacker News / GitHub / resume inbox) ------------------------

const HN_URL = 'https://news.ycombinator.com/item?id=41234567';

/** A person found in an HN "Who wants to be hired?" thread: handle, no real name. */
const HN_ROW: RankedCandidatePayload = {
  fullName: null,
  handle: 'jdoe',
  email: null,
  linkedin: null,
  github: null,
  location: 'Austin, TX',
  skills: ['Python'],
  finalScore: 77,
  source: 'HACKER_NEWS',
  sourceCandidateId: '41234567',
  sourceUrl: HN_URL,
  sourcedAt: '2026-10-14T09:00:00Z',
  provenance: [
    {
      source: 'HACKER_NEWS',
      sourceCandidateId: '41234567',
      sourceUrl: HN_URL,
      retrievedAt: '2026-10-14T09:00:00Z',
      method: 'PUBLIC_PAGE',
      evidence: 'Ask HN: Who wants to be hired? (October 2026), comment by jdoe',
    },
  ],
};

/** The same kind of person found through the GitHub REST user search. */
const GH_ROW: RankedCandidatePayload = {
  fullName: 'Jane Doe',
  handle: 'jdoe',
  email: null,
  linkedin: null,
  github: 'https://github.com/jdoe',
  skills: ['Python', 'Django'],
  finalScore: 81,
  source: 'GITHUB',
  sourceCandidateId: 'jdoe',
  sourceUrl: 'https://github.com/jdoe',
  sourcedAt: '2026-10-14T10:00:00Z',
  provenance: [
    {
      source: 'GITHUB',
      sourceCandidateId: 'jdoe',
      sourceUrl: 'https://github.com/jdoe',
      retrievedAt: '2026-10-14T10:00:00Z',
      method: 'OFFICIAL_API',
      evidence: 'GitHub profile @jdoe via REST user search (location:Austin language:Python)',
    },
  ],
};

describe('CandidateIngestionService — provenance', () => {
  it('persists sourceUrl, sourcedAt and provenance, with the handle as the name fallback', async () => {
    const { service, repo } = makeService();
    const res = await service.ingest(REQ, [HN_ROW]);

    expect(res.created).toBe(1);
    const c = repo.store[0];
    // No real name: the handle is shown as-is, never an invented name.
    expect(c.firstName).toBe('jdoe');
    expect(c.lastName).toBe('');
    expect(c.source).toBe('HACKER_NEWS');
    expect(c.sourceUrl).toBe(HN_URL);
    expect(c.sourcedAt).toBe('2026-10-14T09:00:00.000Z');
    expect(c.provenance).toEqual([
      {
        source: 'HACKER_NEWS',
        sourceCandidateId: '41234567',
        sourceUrl: HN_URL,
        retrievedAt: '2026-10-14T09:00:00.000Z',
        method: 'PUBLIC_PAGE',
        evidence: 'Ask HN: Who wants to be hired? (October 2026), comment by jdoe',
      },
    ]);
    // The HN page is provenance, not a LinkedIn profile.
    expect(c.linkedin).toBeNull();
    expect(c.email).toMatch(/^sourced-[0-9a-f]{12}@sourced\.local$/);
  });

  it('keeps a file-sourced candidate with a null sourceUrl', async () => {
    const { service, repo } = makeService();
    await service.ingest(REQ, [
      {
        fullName: 'Ana Lima',
        email: 'ana.lima@acme.com',
        source: 'MONSTER',
        sourceCandidateId: '9f86d081884c7d65',
        sourceUrl: null,
        sourcedAt: '2026-10-14T08:00:00Z',
        provenance: [
          {
            source: 'MONSTER',
            sourceCandidateId: '9f86d081884c7d65',
            sourceUrl: null,
            retrievedAt: '2026-10-14T08:00:00Z',
            method: 'MANUAL_UPLOAD',
            evidence: 'File ana_lima_resume.pdf in resume inbox (monster/)',
          },
        ],
      },
    ]);
    expect(repo.store[0].source).toBe('MONSTER');
    expect(repo.store[0].sourceUrl).toBeNull();
    expect(repo.store[0].provenance[0].method).toBe('MANUAL_UPLOAD');
  });

  it('only stores linkedin.com URLs in the linkedin column', async () => {
    const { service, repo } = makeService();
    await service.ingest(REQ, [
      { fullName: 'A One', email: 'a1@acme.com', linkedin: 'https://github.com/a1' },
      {
        fullName: 'A Two',
        email: 'a2@acme.com',
        profileUrl: 'https://news.ycombinator.com/user?id=a2',
      },
      {
        fullName: 'A Three',
        email: 'a3@acme.com',
        linkedin: 'https://linkedin.com.evil.example/in/a3',
      },
      { fullName: 'A Four', email: 'a4@acme.com', linkedin: 'https://www.linkedin.com/in/a4' },
      { fullName: 'A Five', email: 'a5@acme.com', linkedin: 'linkedin.com/in/a5' },
    ]);
    const byFirst = (n: string) => repo.store.find((c) => c.lastName === n)!;
    expect(byFirst('One').linkedin).toBeNull();
    expect(byFirst('Two').linkedin).toBeNull();
    expect(byFirst('Three').linkedin).toBeNull();
    expect(byFirst('Four').linkedin).toBe('https://www.linkedin.com/in/a4');
    expect(byFirst('Five').linkedin).toBe('linkedin.com/in/a5');
  });

  it('nulls an unknown source on the column but keeps the raw value in provenance', async () => {
    const { service, repo } = makeService();
    await service.ingest(REQ, [
      {
        ...GH_ROW,
        source: 'STACK_OVERFLOW',
        sourceCandidateId: 'so-1',
        provenance: [
          { ...GH_ROW.provenance![0], source: 'STACK_OVERFLOW', sourceCandidateId: 'so-1' },
        ],
      },
    ]);
    expect(repo.store[0].source).toBeNull();
    expect(repo.store[0].provenance[0].source).toBe('STACK_OVERFLOW');
  });

  it('normalises a known source written in another case', async () => {
    const { service, repo } = makeService();
    await service.ingest(REQ, [{ ...GH_ROW, source: 'github' }]);
    expect(repo.store[0].source).toBe('GITHUB');
  });

  it('drops provenance entries that identify nothing', async () => {
    const { service, repo } = makeService();
    await service.ingest(REQ, [
      {
        ...GH_ROW,
        provenance: [
          GH_ROW.provenance![0],
          { source: 'GITHUB', sourceCandidateId: null, method: 'OFFICIAL_API' },
          { source: 'HACKER_NEWS', sourceCandidateId: '1', method: null },
          { source: 'GITHUB', sourceCandidateId: 'jdoe', method: 'OFFICIAL_API' }, // duplicate key
        ],
      },
    ]);
    expect(repo.store[0].provenance).toHaveLength(1);
    expect(repo.store[0].provenance[0].sourceCandidateId).toBe('jdoe');
  });

  it('is idempotent on (source, sourceCandidateId) even when the placeholder email changes', async () => {
    const { service, repo } = makeService();
    await service.ingest(REQ, [HN_ROW]);
    // Second run learns a LinkedIn URL, which changes the placeholder key, and
    // carries no page URL; only the HN comment id can identify the person.
    const again = await service.ingest(REQ, [
      {
        ...HN_ROW,
        linkedin: 'https://www.linkedin.com/in/jdoe',
        sourceUrl: null,
        provenance: [{ ...HN_ROW.provenance![0], sourceUrl: null }],
      },
    ]);
    expect(again.created).toBe(0);
    expect(again.updated).toBe(1);
    expect(repo.store).toHaveLength(1);
    expect(repo.store[0].linkedin).toBe('https://www.linkedin.com/in/jdoe'); // filled, was blank
    expect(repo.store[0].provenance).toHaveLength(1);
  });

  it('dedupes on sourceUrl for a row stored before it carried provenance', async () => {
    const { service, repo } = makeService();
    await service.ingest(REQ, [{ ...HN_ROW, provenance: undefined, sourceCandidateId: null }]);
    expect(repo.store[0].provenance).toEqual([]);

    const again = await service.ingest(REQ, [
      { ...HN_ROW, linkedin: 'https://linkedin.com/in/jdoe' },
    ]);
    expect(again.updated).toBe(1);
    expect(repo.store).toHaveLength(1);
    expect(repo.store[0].provenance).toHaveLength(1);
  });

  it('refreshes a provenance entry seen again instead of duplicating it', async () => {
    const { service, repo } = makeService();
    await service.ingest(REQ, [HN_ROW]);
    await service.ingest(REQ, [
      {
        ...HN_ROW,
        provenance: [{ ...HN_ROW.provenance![0], retrievedAt: '2026-10-20T09:00:00Z' }],
      },
    ]);
    expect(repo.store[0].provenance).toHaveLength(1);
    expect(repo.store[0].provenance[0].retrievedAt).toBe('2026-10-20T09:00:00.000Z');
  });

  it('merges provenance when the same person arrives from a new source', async () => {
    const { service, repo } = makeService();
    await service.ingest(REQ, [{ ...HN_ROW, email: 'jdoe@acme.dev' }]);
    const again = await service.ingest(REQ, [{ ...GH_ROW, email: 'jdoe@acme.dev' }]);

    expect(again.created).toBe(0);
    expect(again.updated).toBe(1);
    expect(repo.store).toHaveLength(1);
    const c = repo.store[0];
    expect(c.provenance.map((p) => p.source)).toEqual(['HACKER_NEWS', 'GITHUB']);
    // The primary source stays where the person was first found.
    expect(c.source).toBe('HACKER_NEWS');
    expect(c.sourceUrl).toBe(HN_URL);
    expect(c.sourcedAt).toBe('2026-10-14T09:00:00.000Z');
    // The handle stood in for the name until a source reported the real one.
    expect(c.firstName).toBe('Jane');
    expect(c.lastName).toBe('Doe');
  });

  it('links a GitHub profile the person posted on HN to their GitHub row', async () => {
    const { service, repo } = makeService();
    await service.ingest(REQ, [GH_ROW]);
    const again = await service.ingest(REQ, [{ ...HN_ROW, github: 'https://github.com/jdoe' }]);

    expect(again.updated).toBe(1);
    expect(repo.store).toHaveLength(1);
    expect(repo.store[0].provenance.map((p) => p.source)).toEqual(['GITHUB', 'HACKER_NEWS']);
    expect(repo.store[0].firstName).toBe('Jane'); // real name not replaced by the handle
  });

  it('does not treat a GitHub repository link as the person', async () => {
    const { service, repo } = makeService();
    await service.ingest(REQ, [GH_ROW]);
    await service.ingest(REQ, [{ ...HN_ROW, github: 'https://github.com/jdoe/some-project' }]);
    expect(repo.store).toHaveLength(2);
  });

  it('never merges two contact-less people because they share a name', async () => {
    const { service, repo } = makeService();
    await service.ingest(REQ, [
      {
        ...GH_ROW,
        github: null,
        sourceCandidateId: 'jsmith-a',
        sourceUrl: 'https://github.com/jsmith-a',
        fullName: 'John Smith',
        provenance: [],
      },
      {
        ...GH_ROW,
        github: null,
        sourceCandidateId: 'jsmith-b',
        sourceUrl: 'https://github.com/jsmith-b',
        fullName: 'John Smith',
        provenance: [],
      },
    ]);
    expect(repo.store).toHaveLength(2);
    expect(repo.store[0].email).not.toBe(repo.store[1].email);
  });
});
