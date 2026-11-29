import { ServiceUnavailableException } from '@nestjs/common';
import type { Candidate, CandidateIdentityKeys, CandidateRepository } from '@rap/candidate';
import type {
  AiServiceClient,
  ImportUrlsInput,
  ImportUrlsResult,
  UploadResumesInput,
  UploadResumesResult,
} from '@rap/integrations';
import { AppException, AuditRecorder, CandidateSource } from '@rap/shared';
import { CandidateIngestionService } from '../ai-jobs/candidate-ingestion.service';
import { CandidateImportService, UploadedResumeFile } from './candidate-import.service';

/** The few CandidateRepository members ingestion uses, in memory. */
class FakeCandidateRepo {
  store: Candidate[] = [];
  async create(c: Candidate) {
    this.store.push(c);
    return c;
  }
  async update(id: string, patch: Partial<Candidate>) {
    const c = this.store.find((x) => x.id === id);
    if (c) Object.assign(c, patch);
    return c ?? null;
  }
  async findDuplicateInRequirement(requirementId: string, keys: CandidateIdentityKeys) {
    return (
      this.store.find(
        (c) =>
          c.requirementId === requirementId &&
          ((!!keys.email && c.email === keys.email) ||
            (keys.sourceIds ?? []).some((id) =>
              (c.provenance ?? []).some(
                (p) => p.source === id.source && p.sourceCandidateId === id.sourceCandidateId,
              ),
            )),
      ) ?? null
    );
  }
}

const REQUIREMENT = {
  id: 'req-uuid-1',
  reference: 'RQ-26-0000001',
  title: 'Senior Python Developer',
  clientName: 'Fixture Client',
  endClientName: 'Confidential End Client',
  location: 'Austin, TX',
  remote: false,
  employmentType: 'C2C',
  minExperienceYears: 5,
  skills: ['Python', 'FastAPI'],
  rateMin: 60,
  rateMax: 75,
  currency: 'USD',
  description: 'Build APIs.',
  workAuthorizationsAllowed: ['US_CITIZEN'],
  taxTermsAllowed: ['C2C'],
  openings: 2,
};

/** One person per URL, shaped like the agents service's import result. */
function webRow(url: string, fullName: string | null, email: string | null = null) {
  return {
    rank: 1,
    fullName,
    email,
    skills: ['Python'],
    finalScore: 81.6,
    source: 'WEB',
    sourceCandidateId: `id-${url.length}`,
    sourceUrl: url,
    sourcedAt: '2026-10-14T10:00:00Z',
    provenance: [
      {
        source: 'WEB',
        sourceCandidateId: `id-${url.length}`,
        sourceUrl: url,
        retrievedAt: '2026-10-14T10:00:00Z',
        method: 'PUBLIC_PAGE',
        evidence: `Imported by a recruiter from ${new URL(url).host}`,
      },
    ],
  };
}

function build(
  options: {
    configured?: boolean;
    importResult?: (input: ImportUrlsInput) => ImportUrlsResult;
    uploadResult?: (input: UploadResumesInput) => UploadResumesResult;
  } = {},
) {
  const importCalls: ImportUrlsInput[] = [];
  const uploadCalls: UploadResumesInput[] = [];
  const ai = {
    configured: options.configured ?? true,
    importUrls: async (input: ImportUrlsInput) => {
      importCalls.push(input);
      return (
        options.importResult?.(input) ?? {
          requirementId: input.requirementId,
          rankedCandidates: input.urls.map((url, i) => webRow(url, `Person ${i + 1} Tester`)),
          skipped: [],
          meta: {},
        }
      );
    },
    uploadResumes: async (input: UploadResumesInput) => {
      uploadCalls.push(input);
      return (
        options.uploadResult?.(input) ?? {
          saved: input.files.map((f) => ({ fileName: f.fileName, sha256: 'abc' })),
          duplicates: [],
          rejected: [],
        }
      );
    },
  } as unknown as AiServiceClient;

  const repo = new FakeCandidateRepo();
  const ingestion = new CandidateIngestionService(repo as unknown as CandidateRepository);
  const requirements = {
    getEntityByReqId: async (id: string) => {
      if (id !== REQUIREMENT.id && id !== REQUIREMENT.reference) throw new Error('not found');
      return REQUIREMENT;
    },
  };
  const audits: unknown[] = [];
  const audit: AuditRecorder = {
    record: async (event: unknown) => {
      audits.push(event);
    },
  } as unknown as AuditRecorder;

  const service = new CandidateImportService(requirements as never, ingestion, ai, audit);
  return { service, repo, importCalls, uploadCalls, audits };
}

const ACTOR = { id: 'usr-recruiter' };

describe('CandidateImportService.importUrls', () => {
  it('sends the sourcing-run requirement context and saves each person with WEB provenance', async () => {
    const { service, repo, importCalls } = build();

    const res = await service.importUrls(
      'RQ-26-0000001',
      ['https://jdoe.dev/resume', 'https://blog.example.org/about'],
      ACTOR,
    );

    expect(res).toEqual({ imported: 2, created: 2, updated: 0, skipped: [] });
    expect(importCalls).toHaveLength(1);
    expect(importCalls[0].requirementId).toBe('req-uuid-1');
    expect(importCalls[0].urls).toEqual([
      'https://jdoe.dev/resume',
      'https://blog.example.org/about',
    ]);
    // Same context a sourcing run sends — and the masked end client never leaves.
    expect(importCalls[0].requirement).toMatchObject({
      id: 'req-uuid-1',
      reference: 'RQ-26-0000001',
      title: 'Senior Python Developer',
      skills: ['Python', 'FastAPI'],
      taxTermsAllowed: ['C2C'],
    });
    expect(importCalls[0].requirement).not.toHaveProperty('endClientName');

    expect(repo.store).toHaveLength(2);
    const person = repo.store[0];
    expect(person.requirementId).toBe('req-uuid-1');
    expect(person.source).toBe(CandidateSource.WEB);
    expect(person.sourceUrl).toBe('https://jdoe.dev/resume');
    expect(person.ownerId).toBe('usr-recruiter');
    expect(person.matchScore).toBe(82);
    expect(person.provenance[0]).toMatchObject({ source: 'WEB', method: 'PUBLIC_PAGE' });
  });

  it('refreshes a person imported again instead of creating a second row', async () => {
    const { service, repo } = build();
    await service.importUrls(REQUIREMENT.id, ['https://jdoe.dev/resume'], ACTOR);
    const again = await service.importUrls(REQUIREMENT.id, ['https://jdoe.dev/resume'], ACTOR);

    expect(again).toEqual({ imported: 1, created: 0, updated: 1, skipped: [] });
    expect(repo.store).toHaveLength(1);
  });

  it('never sends a blocked job board to the agents service', async () => {
    const { service, importCalls, repo } = build();

    const res = await service.importUrls(
      REQUIREMENT.id,
      [
        'https://www.linkedin.com/in/jane-doe',
        'https://jdoe.dev/resume',
        'https://www.dice.com/profile/123',
      ],
      ACTOR,
    );

    expect(importCalls[0].urls).toEqual(['https://jdoe.dev/resume']);
    expect(res.created).toBe(1);
    expect(res.skipped.map((s) => [s.url, s.code])).toEqual([
      ['https://www.linkedin.com/in/jane-doe', 'BLOCKED_DOMAIN'],
      ['https://www.dice.com/profile/123', 'BLOCKED_DOMAIN'],
    ]);
    expect(res.skipped[0].reason).toContain('Upload resumes');
    expect(repo.store).toHaveLength(1);
  });

  it('does not call the agents service at all when every URL is blocked', async () => {
    const { service, importCalls } = build();
    const res = await service.importUrls(
      REQUIREMENT.id,
      ['https://in.indeed.com/r/abc', 'https://monster.com/x'],
      ACTOR,
    );
    expect(importCalls).toHaveLength(0);
    expect(res.imported).toBe(0);
    expect(res.skipped.map((s) => s.code)).toEqual(['BLOCKED_DOMAIN', 'BLOCKED_DOMAIN']);
  });

  it("passes the agents service's skips through, in the order the URLs were given", async () => {
    const { service } = build({
      importResult: (input) => ({
        requirementId: input.requirementId,
        rankedCandidates: [webRow('https://c.example.org/cv', 'Cee Person')],
        skipped: [
          {
            url: 'https://b.example.org/',
            code: 'ROBOTS_DISALLOWED',
            reason: 'robots.txt disallows it',
          },
          { url: 'https://a.example.org/', code: 'NOT_A_CANDIDATE', reason: 'No person found' },
        ],
      }),
    });

    const res = await service.importUrls(
      REQUIREMENT.id,
      ['https://a.example.org/', 'https://b.example.org/', 'https://c.example.org/cv'],
      ACTOR,
    );

    expect(res).toMatchObject({ imported: 1, created: 1, updated: 0 });
    expect(res.skipped).toEqual([
      { url: 'https://a.example.org/', code: 'NOT_A_CANDIDATE', reason: 'No person found' },
      {
        url: 'https://b.example.org/',
        code: 'ROBOTS_DISALLOWED',
        reason: 'robots.txt disallows it',
      },
    ]);
  });

  it('reports a returned row that has no name or email against its URL', async () => {
    const { service, repo } = build({
      importResult: (input) => ({
        requirementId: input.requirementId,
        rankedCandidates: [{ ...webRow(input.urls[0], null), handle: null }],
        skipped: [],
      }),
    });

    const res = await service.importUrls(REQUIREMENT.id, ['https://jdoe.dev/'], ACTOR);

    expect(res.imported).toBe(0);
    expect(res.skipped).toEqual([
      expect.objectContaining({ url: 'https://jdoe.dev/', code: 'NOT_A_CANDIDATE' }),
    ]);
    expect(repo.store).toHaveLength(0);
  });

  it('collapses duplicate URLs and records an audit entry with counts only', async () => {
    const { service, importCalls, audits } = build();
    await service.importUrls(
      REQUIREMENT.id,
      [' https://jdoe.dev/resume ', 'https://jdoe.dev/resume'],
      ACTOR,
    );
    expect(importCalls[0].urls).toEqual(['https://jdoe.dev/resume']);
    expect(audits).toEqual([
      expect.objectContaining({
        actorId: 'usr-recruiter',
        targetId: 'req-uuid-1',
        metadata: { source: 'WEB', urlCount: 1, created: 1, updated: 0, skipped: 0 },
      }),
    ]);
  });

  it.each([
    [[] as string[], 'Provide 1 to 5 URLs.'],
    [
      [
        'https://a.org/1',
        'https://a.org/2',
        'https://a.org/3',
        'https://a.org/4',
        'https://a.org/5',
        'https://a.org/6',
      ],
      'Provide 1 to 5 URLs.',
    ],
    [['ftp://files.example.org/cv.pdf'], 'URL 1 must use http or https'],
    [['https://user:secret@example.org/'], 'URL 1 must not contain a username or password'],
    [
      ['http://127.0.0.1:8000/v1/health'],
      'URL 1 must be a public web page, not a local or private-network address',
    ],
    [
      ['http://169.254.169.254/latest/meta-data'],
      'URL 1 must be a public web page, not a local or private-network address',
    ],
    [
      ['http://localhost:3000/'],
      'URL 1 must be a public web page, not a local or private-network address',
    ],
    [['http://[::1]/'], 'URL 1 must be a public web page, not a local or private-network address'],
    [['not a url'], 'URL 1 must be a full web address such as https://example.org/resume'],
  ])('rejects %j with a 400 before calling anything', async (urls, message) => {
    const { service, importCalls } = build();
    const error = await service.importUrls(REQUIREMENT.id, urls, ACTOR).catch((e) => e);
    expect(error).toBeInstanceOf(AppException);
    expect(error.getStatus()).toBe(400);
    expect(error.message).toBe(message);
    expect(importCalls).toHaveLength(0);
  });

  it('returns 503 when the AI service is not configured', async () => {
    const { service, importCalls } = build({ configured: false });
    await expect(
      service.importUrls(REQUIREMENT.id, ['https://jdoe.dev/'], ACTOR),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(importCalls).toHaveLength(0);
  });
});

function file(originalname: string, content = 'resume text', size?: number): UploadedResumeFile {
  const buffer = Buffer.from(content);
  return {
    originalname,
    buffer,
    size: size ?? buffer.length,
    mimetype: 'application/octet-stream',
  };
}

describe('CandidateImportService.uploadResumes', () => {
  it('forwards supported files with a content type derived from the extension', async () => {
    const { service, uploadCalls } = build();

    const res = await service.uploadResumes('dice', [
      file('Jane_Doe.PDF', '%PDF-1.7'),
      file('john.docx'),
      file('notes.md'),
    ]);

    expect(uploadCalls).toHaveLength(1);
    expect(uploadCalls[0].source).toBe('dice');
    expect(
      uploadCalls[0].files.map((f) => [
        f.fileName,
        f.contentType,
        Buffer.from(f.content).toString(),
      ]),
    ).toEqual([
      ['Jane_Doe.PDF', 'application/pdf', '%PDF-1.7'],
      [
        'john.docx',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'resume text',
      ],
      ['notes.md', 'text/markdown', 'resume text'],
    ]);
    expect(res.saved.map((s) => s.fileName)).toEqual(['Jane_Doe.PDF', 'john.docx', 'notes.md']);
  });

  it("returns the agents service's body unchanged when nothing was rejected locally", async () => {
    const body = { saved: [], duplicates: [{ fileName: 'a.pdf', sha256: 'f00' }], rejected: [] };
    const { service } = build({ uploadResult: () => body });
    expect(await service.uploadResumes('email', [file('a.pdf')])).toBe(body);
  });

  it('rejects unsupported and empty files locally and still forwards the rest', async () => {
    const { service, uploadCalls } = build({
      uploadResult: (input) => ({
        saved: input.files.map((f) => ({ fileName: f.fileName, sha256: 'abc' })),
        duplicates: [],
        rejected: [{ fileName: 'cv.txt', reason: 'Could not read the file.' }],
      }),
    });

    const res = await service.uploadResumes('other', [
      file('setup.exe'),
      file('empty.pdf', ''),
      file('cv.txt'),
      file('resume.html'),
    ]);

    expect(uploadCalls[0].files.map((f) => f.fileName)).toEqual(['cv.txt', 'resume.html']);
    expect(res.rejected.map((r) => r.fileName)).toEqual(['setup.exe', 'empty.pdf', 'cv.txt']);
    expect(res.rejected[0].reason).toMatch(/Unsupported file type/);
    expect(res.rejected[1].reason).toBe('The file is empty.');
  });

  it('does not call the agents service when every file is rejected', async () => {
    const { service, uploadCalls } = build();
    const res = await service.uploadResumes('monster', [file('photo.png'), file('old.doc')]);
    expect(uploadCalls).toHaveLength(0);
    expect(res).toEqual({
      saved: [],
      duplicates: [],
      rejected: [
        expect.objectContaining({ fileName: 'photo.png' }),
        expect.objectContaining({ fileName: 'old.doc' }),
      ],
    });
  });

  it('strips any directory part and re-decodes a UTF-8 file name busboy read as latin1', async () => {
    const { service, uploadCalls } = build();
    const latin1 = Buffer.from('José Resume.pdf', 'utf8').toString('latin1');
    await service.uploadResumes('email', [file('../../etc/cv.pdf'), file(latin1)]);
    expect(uploadCalls[0].files.map((f) => f.fileName)).toEqual(['cv.pdf', 'José Resume.pdf']);
  });

  it('rejects files over 10 MB without forwarding them', async () => {
    const { service, uploadCalls } = build();
    const big = { ...file('big.pdf'), buffer: Buffer.alloc(10 * 1024 * 1024 + 1, 1) };
    const res = await service.uploadResumes('email', [big, file('ok.pdf')]);
    expect(uploadCalls[0].files.map((f) => f.fileName)).toEqual(['ok.pdf']);
    expect(res.rejected).toEqual([{ fileName: 'big.pdf', reason: 'Larger than 10 MB.' }]);
  });

  it.each([
    ['linkedin', [file('a.pdf')]],
    ['email', []],
    ['email', Array.from({ length: 21 }, (_, i) => file(`cv-${i}.pdf`))],
  ])('400s for source %s with %#', async (source, files) => {
    const { service, uploadCalls } = build();
    const error = await service.uploadResumes(source, files).catch((e) => e);
    expect(error).toBeInstanceOf(AppException);
    expect(error.getStatus()).toBe(400);
    expect(uploadCalls).toHaveLength(0);
  });

  it('returns 503 when the AI service is not configured', async () => {
    const { service, uploadCalls } = build({ configured: false });
    await expect(service.uploadResumes('email', [file('a.pdf')])).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(uploadCalls).toHaveLength(0);
  });
});
