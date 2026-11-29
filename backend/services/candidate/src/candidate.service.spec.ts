import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AuditRecorder, CandidateSource, CandidateStatus, generateId } from '@rap/shared';
import { InMemoryCandidateRepository } from './adapters/in-memory-candidate.repository';
import { CandidateService } from './candidate.service';
import { Candidate } from './domain/candidate.entity';
import { CandidateProvenanceEntry } from './domain/provenance';
import { CandidateView } from './dto/candidate.response';
import { CreateCandidateDto } from './dto/create-candidate.dto';
import { ListCandidatesQueryDto } from './dto/list-candidates.query.dto';

const REQ = 'req-provenance';
const HN_URL = 'https://news.ycombinator.com/item?id=41234567';

const HN_ENTRY: CandidateProvenanceEntry = {
  source: 'HACKER_NEWS',
  sourceCandidateId: '41234567',
  sourceUrl: HN_URL,
  retrievedAt: '2026-10-14T09:00:00.000Z',
  method: 'PUBLIC_PAGE',
  evidence: 'Ask HN: Who wants to be hired? (October 2026), comment by jdoe',
};

/** A sourced candidate as ingestion writes it: handle as name, no real email. */
function sourced(p: Partial<Candidate> = {}): Candidate {
  const now = new Date().toISOString();
  return {
    id: generateId(),
    requirementId: REQ,
    firstName: 'jdoe',
    lastName: '',
    email: 'sourced-0123456789ab@sourced.local',
    phone: null,
    headline: null,
    location: null,
    timeZone: null,
    avatarUrl: null,
    status: CandidateStatus.NEW,
    matchScore: 77,
    experienceYears: null,
    skills: [],
    workAuthorization: null,
    workAuthExpiry: null,
    noticePeriodDays: null,
    source: CandidateSource.HACKER_NEWS,
    linkedin: null,
    sourceUrl: HN_URL,
    sourcedAt: '2026-10-14T09:00:00.000Z',
    provenance: [HN_ENTRY],
    onProject: false,
    lastProjectEndDate: null,
    relocation: false,
    travelPercent: null,
    references: [],
    resumeCleaned: false,
    vendorId: null,
    ssnLast4: null,
    consentGiven: false,
    communicationPreferences: { email: true, sms: false },
    ownerId: null,
    createdAt: now,
    updatedAt: now,
    ...p,
  };
}

describe('CandidateService — provenance in the candidate API', () => {
  let repo: InMemoryCandidateRepository;
  let service: CandidateService;

  beforeEach(() => {
    repo = new InMemoryCandidateRepository();
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    service = new CandidateService(repo, audit as unknown as AuditRecorder);
  });

  it('returns sourceUrl, sourcedAt and provenance from GET /candidates/:id', async () => {
    const created = await repo.create(sourced());
    const view = (await service.getById(created.id, false)) as CandidateView;

    expect(view.source).toBe('HACKER_NEWS');
    expect(view.sourceUrl).toBe(HN_URL);
    expect(view.sourcedAt).toBe('2026-10-14T09:00:00.000Z');
    expect(view.provenance).toEqual([HN_ENTRY]);
    // Handle fallback: the serializer passes an empty last name through as-is.
    expect(view.firstName).toBe('jdoe');
    expect(view.lastName).toBe('');
  });

  it('filters GET /candidates by one of the new sources', async () => {
    await repo.create(sourced());
    const query = plainToInstance(ListCandidatesQueryDto, { source: CandidateSource.HACKER_NEWS });
    const page = await service.list(query);

    expect(page.items).toHaveLength(1);
    expect(page.items[0].provenance[0].sourceCandidateId).toBe('41234567');
  });

  it('returns provenance: [] and null source fields for a manually created candidate', async () => {
    const created = await service.create({
      firstName: 'Manual',
      lastName: 'Entry',
      email: 'manual.entry@acme.com',
    } as CreateCandidateDto);

    expect(created.sourceUrl).toBeNull();
    expect(created.sourcedAt).toBeNull();
    expect(created.provenance).toEqual([]);
  });
});

describe('InMemoryCandidateRepository — sourcing identity keys', () => {
  let repo: InMemoryCandidateRepository;

  beforeEach(async () => {
    repo = new InMemoryCandidateRepository();
    await repo.create(sourced({ id: 'cand-hn' }));
  });

  it('finds the person by (source, sourceCandidateId)', async () => {
    const hit = await repo.findDuplicateInRequirement(REQ, {
      sourceIds: [{ source: 'HACKER_NEWS', sourceCandidateId: '41234567' }],
    });
    expect(hit?.id).toBe('cand-hn');
  });

  it('finds the person by sourceUrl', async () => {
    const hit = await repo.findDuplicateInRequirement(REQ, { sourceUrls: [HN_URL] });
    expect(hit?.id).toBe('cand-hn');
  });

  it('does not match the same id on a different source, or another requirement', async () => {
    expect(
      await repo.findDuplicateInRequirement(REQ, {
        sourceIds: [{ source: 'GITHUB', sourceCandidateId: '41234567' }],
      }),
    ).toBeNull();
    expect(await repo.findDuplicateInRequirement('req-other', { sourceUrls: [HN_URL] })).toBeNull();
  });
});

describe('Candidate DTOs — new sources and handle-only names', () => {
  it('accepts the new sources on the list filter and rejects unknown ones', async () => {
    for (const source of ['HACKER_NEWS', 'GITHUB', 'EMAIL_INBOX', 'WEB']) {
      const dto = plainToInstance(ListCandidatesQueryDto, { source });
      expect(await validate(dto)).toHaveLength(0);
    }
    const bad = plainToInstance(ListCandidatesQueryDto, { source: 'PDL' });
    expect((await validate(bad)).map((e) => e.property)).toContain('source');
  });

  it('accepts WEB ("Public web page") as a candidate source', async () => {
    expect(CandidateSource.WEB).toBe('WEB');
    const dto = plainToInstance(CreateCandidateDto, {
      firstName: 'Jane',
      lastName: 'Doe',
      email: 'jane@acme.dev',
      source: 'WEB',
    });
    expect(await validate(dto)).toHaveLength(0);
  });

  it('accepts an empty last name (handle fallback)', async () => {
    const dto = plainToInstance(CreateCandidateDto, {
      firstName: 'jdoe',
      lastName: '',
      email: 'jdoe@acme.dev',
    });
    expect(await validate(dto)).toHaveLength(0);
  });
});
