import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import {
  AI_SERVICE_CLIENT,
  ImportUrlsInput,
  ImportUrlsResult,
  UploadResumesInput,
  UploadResumesResult,
} from '@rap/integrations';
import { AppModule } from '../../apps/api/src/app.module';
import { buildValidationPipe } from '../../apps/api/src/common/pipes/validation-pipe.factory';
import { PaginationHeaderInterceptor } from '../../apps/api/src/common/interceptors/pagination-header.interceptor';
import { EmptyQueryMiddleware } from '../../apps/api/src/common/middleware/empty-query.middleware';
import { loginToken } from './fixtures';

/**
 * Recruiter-supplied candidates: URL import and resume upload, through the real
 * app (auth, permissions, validation, multer, ingestion). Only the AI client is
 * replaced, so nothing here reaches the agents service or the network.
 */
class FakeAi {
  configured = true;
  importCalls: ImportUrlsInput[] = [];
  uploadCalls: UploadResumesInput[] = [];

  async importUrls(input: ImportUrlsInput): Promise<ImportUrlsResult> {
    this.importCalls.push(input);
    const [first, ...rest] = input.urls;
    return {
      requirementId: input.requirementId,
      rankedCandidates: [
        {
          rank: 1,
          fullName: 'Web Fixture',
          email: 'web.fixture@acme.dev',
          skills: ['Java'],
          finalScore: 77,
          source: 'WEB',
          sourceCandidateId: 'a1b2c3d4e5f60718',
          sourceUrl: first,
          sourcedAt: '2026-10-14T10:00:00Z',
          provenance: [
            {
              source: 'WEB',
              sourceCandidateId: 'a1b2c3d4e5f60718',
              sourceUrl: first,
              retrievedAt: '2026-10-14T10:00:00Z',
              method: 'PUBLIC_PAGE',
              evidence: `Imported by a recruiter from ${new URL(first).host}`,
            },
          ],
        },
      ],
      skipped: rest.map((url) => ({
        url,
        code: 'ROBOTS_DISALLOWED',
        reason: 'robots.txt disallows it',
      })),
      meta: {},
    };
  }

  async uploadResumes(input: UploadResumesInput): Promise<UploadResumesResult> {
    this.uploadCalls.push(input);
    return {
      saved: input.files.map((f) => ({ fileName: f.fileName, sha256: 'f'.repeat(64) })),
      duplicates: [],
      rejected: [],
    };
  }
}

describe('Recruiter candidate import (e2e)', () => {
  let app: INestApplication;
  let recruiter: string;
  let support: string;
  let reqRef: string;
  const ai = new FakeAi();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AI_SERVICE_CLIENT)
      .useValue(ai)
      .compile();
    app = moduleRef.createNestApplication();
    app.use(new EmptyQueryMiddleware().use);
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/ready'] });
    app.useGlobalPipes(buildValidationPipe());
    app.useGlobalInterceptors(new PaginationHeaderInterceptor());
    await app.init();

    recruiter = await loginToken(app, 'recruiter@spairotech.com');
    support = await loginToken(app, 'support@spairotech.com');
    const created = await request(app.getHttpServer())
      .post('/api/v1/requirements')
      .set({ Authorization: `Bearer ${recruiter}` })
      .send({
        title: 'Senior Java Developer',
        clientName: 'Fixture Client',
        location: 'Remote',
        remote: true,
        employmentType: 'C2C',
        openings: 1,
        skills: ['Java', 'Spring Boot'],
        currency: 'USD',
      })
      .expect(201);
    reqRef = created.body.reference;
  });
  afterAll(async () => app.close());

  beforeEach(() => {
    ai.configured = true;
    ai.importCalls = [];
    ai.uploadCalls = [];
  });

  const importUrls = (urls: unknown, token = recruiter, ref = reqRef) =>
    request(app.getHttpServer())
      .post(`/api/v1/requirements/${ref}/candidates/import-urls`)
      .set({ Authorization: `Bearer ${token}` })
      .send({ urls });
  const upload = (token = recruiter) =>
    request(app.getHttpServer())
      .post('/api/v1/sourcing/resume-inbox')
      .set({ Authorization: `Bearer ${token}` });

  describe('POST /requirements/:reqId/candidates/import-urls', () => {
    it('imports a page, skips a blocked job board, and saves the person as source WEB', async () => {
      const res = await importUrls([
        'https://jdoe.dev/resume',
        'https://www.linkedin.com/in/someone',
        'https://blog.example.org/about',
      ]).expect(200);

      expect(res.body).toEqual({
        imported: 1,
        created: 1,
        updated: 0,
        skipped: [
          expect.objectContaining({
            url: 'https://www.linkedin.com/in/someone',
            code: 'BLOCKED_DOMAIN',
          }),
          {
            url: 'https://blog.example.org/about',
            code: 'ROBOTS_DISALLOWED',
            reason: 'robots.txt disallows it',
          },
        ],
      });
      // LinkedIn never reached the agents service; the requirement context did.
      expect(ai.importCalls).toHaveLength(1);
      expect(ai.importCalls[0].urls).toEqual([
        'https://jdoe.dev/resume',
        'https://blog.example.org/about',
      ]);
      expect(ai.importCalls[0].requirement).toMatchObject({
        reference: reqRef,
        title: 'Senior Java Developer',
        skills: ['Java', 'Spring Boot'],
      });

      const list = await request(app.getHttpServer())
        .get(`/api/v1/requirements/${reqRef}/candidates?source=WEB`)
        .set({ Authorization: `Bearer ${recruiter}` })
        .expect(200);
      expect(list.body).toHaveLength(1);
      expect(list.body[0]).toMatchObject({
        firstName: 'Web',
        lastName: 'Fixture',
        source: 'WEB',
        sourceUrl: 'https://jdoe.dev/resume',
      });
      expect(list.body[0].provenance[0]).toMatchObject({ source: 'WEB', method: 'PUBLIC_PAGE' });
    });

    it('updates rather than duplicates when the same page is imported again', async () => {
      const res = await importUrls(['https://jdoe.dev/resume']).expect(200);
      expect(res.body).toMatchObject({ imported: 1, created: 0, updated: 1 });
    });

    it('400s on more than 5 URLs, a non-http scheme, or a private address', async () => {
      const six = Array.from({ length: 6 }, (_, i) => `https://a.example.org/${i}`);
      const tooMany = await importUrls(six).expect(400);
      expect(tooMany.body.code).toBe('VALIDATION_FAILED');

      const ftp = await importUrls(['ftp://files.example.org/cv.pdf']).expect(400);
      expect(ftp.body.errors[0].message).toBe('URL must use http or https');

      const internal = await importUrls(['https://jdoe.dev/', 'http://10.0.0.5/admin']).expect(400);
      expect(internal.body.errors[0].message).toBe(
        'URL 2 must be a public web page, not a local or private-network address',
      );
      await importUrls([]).expect(400);
      expect(ai.importCalls).toHaveLength(0);
    });

    it('403s without candidate:create, 404s for an unknown requirement, 503s when AI is unconfigured', async () => {
      await importUrls(['https://jdoe.dev/'], support).expect(403);
      await importUrls(['https://jdoe.dev/'], recruiter, 'RQ-99-9999999').expect(404);
      ai.configured = false;
      await importUrls(['https://jdoe.dev/']).expect(503);
      expect(ai.importCalls).toHaveLength(0);
    });
  });

  describe('POST /sourcing/resume-inbox', () => {
    it('forwards supported files with the source and reports unsupported ones', async () => {
      const res = await upload()
        .field('source', 'dice')
        .attach('files', Buffer.from('%PDF-1.4 fixture'), 'jane-doe.pdf')
        .attach('files', Buffer.from('plain resume'), 'john.txt')
        .attach('files', Buffer.from('MZ'), 'setup.exe')
        .expect(200);

      expect(ai.uploadCalls).toHaveLength(1);
      expect(ai.uploadCalls[0].source).toBe('dice');
      expect(
        ai.uploadCalls[0].files.map((f) => [
          f.fileName,
          f.contentType,
          Buffer.from(f.content).toString(),
        ]),
      ).toEqual([
        ['jane-doe.pdf', 'application/pdf', '%PDF-1.4 fixture'],
        ['john.txt', 'text/plain', 'plain resume'],
      ]);
      expect(res.body.saved.map((s: { fileName: string }) => s.fileName)).toEqual([
        'jane-doe.pdf',
        'john.txt',
      ]);
      expect(res.body.duplicates).toEqual([]);
      expect(res.body.rejected).toEqual([expect.objectContaining({ fileName: 'setup.exe' })]);
    });

    it('400s for an unknown source or no files', async () => {
      const badSource = await upload()
        .field('source', 'linkedin')
        .attach('files', Buffer.from('x'), 'a.pdf')
        .expect(400);
      expect(badSource.body.code).toBe('VALIDATION_FAILED');
      await upload().field('source', 'email').expect(400);
      expect(ai.uploadCalls).toHaveLength(0);
    });

    it('413s for a file over 10 MB and 400s for more than 20 files', async () => {
      const big = await upload()
        .field('source', 'email')
        .attach('files', Buffer.alloc(10 * 1024 * 1024 + 1, 0x41), 'big.pdf')
        .expect(413);
      expect(big.body.message).toBe('Each resume must be 10 MB or smaller.');

      let many = upload().field('source', 'email');
      for (let i = 0; i < 21; i += 1) many = many.attach('files', Buffer.from('cv'), `cv-${i}.txt`);
      const tooMany = await many.expect(400);
      expect(tooMany.body.message).toBe('Upload 1 to 20 resumes at a time, in the "files" field.');
      expect(ai.uploadCalls).toHaveLength(0);
    });

    it('403s without candidate:create and 503s when AI is unconfigured', async () => {
      await upload(support)
        .field('source', 'email')
        .attach('files', Buffer.from('x'), 'a.pdf')
        .expect(403);
      ai.configured = false;
      await upload()
        .field('source', 'email')
        .attach('files', Buffer.from('x'), 'a.pdf')
        .expect(503);
      expect(ai.uploadCalls).toHaveLength(0);
    });
  });
});
