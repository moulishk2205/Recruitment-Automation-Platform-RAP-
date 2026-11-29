import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../../apps/api/src/app.module';
import { buildValidationPipe } from '../../apps/api/src/common/pipes/validation-pipe.factory';
import { PaginationHeaderInterceptor } from '../../apps/api/src/common/interceptors/pagination-header.interceptor';
import { EmptyQueryMiddleware } from '../../apps/api/src/common/middleware/empty-query.middleware';
import { loginToken } from './fixtures';

/** Recruiter workflow v2 — requirement-centric behaviour. */
describe('Requirement-centric workflow (e2e)', () => {
  let app: INestApplication;
  let token: string;
  // Fixture requirements (public REQ_IDs), created below — memory mode starts empty.
  let javaReq: string;
  let dotnetReq: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.use(new EmptyQueryMiddleware().use);
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/ready'] });
    app.useGlobalPipes(buildValidationPipe());
    app.useGlobalInterceptors(new PaginationHeaderInterceptor());
    await app.init();
    token = await loginToken(app, 'recruiter@spairotech.com');

    const requirement = (title: string, skills: string[]) =>
      post('/api/v1/requirements', {
        title, clientName: 'Fixture Client', location: 'Remote', remote: true,
        employmentType: 'C2C', openings: 1, skills, currency: 'USD',
      }).expect(201);
    javaReq = (await requirement('Senior Java Developer', ['Java', 'Spring Boot', 'AWS'])).body.reference;
    dotnetReq = (await requirement('.NET Solutions Architect', ['C#', '.NET', 'Azure'])).body.reference;
    await post(`/api/v1/requirements/${javaReq}/candidates`, {
      firstName: 'Java', lastName: 'Fixture', email: 'java.fixture@example.com', source: 'LINKEDIN',
    }).expect(201);
    await post(`/api/v1/requirements/${dotnetReq}/candidates`, {
      firstName: 'Dotnet', lastName: 'Fixture', email: 'dotnet.fixture@example.com', source: 'LINKEDIN',
    }).expect(201);
  });
  afterAll(async () => app.close());

  const get = (u: string) => request(app.getHttpServer()).get(u).set({ Authorization: `Bearer ${token}` });
  const post = (u: string, b?: unknown) => request(app.getHttpServer()).post(u).set({ Authorization: `Bearer ${token}` }).send(b ?? {});
  const seqOf = (reference: string): number => Number(reference.split('-')[2]);

  it('requirements expose RQ-YY-NNNNNNN references', async () => {
    const res = await get('/api/v1/requirements').expect(200);
    expect(res.body.length).toBeGreaterThan(0);
    for (const r of res.body) expect(r.reference).toMatch(/^RQ-\d{2}-\d{7}$/);
  });

  it('resolves a requirement by its public REQ_ID', async () => {
    const res = await get(`/api/v1/requirements/${javaReq}`).expect(200);
    expect(res.body.title).toBe('Senior Java Developer');
  });

  it('scopes candidates to a requirement — isolation between requirements (§12)', async () => {
    const java = await get(`/api/v1/requirements/${javaReq}/candidates`).expect(200);
    const dotnet = await get(`/api/v1/requirements/${dotnetReq}/candidates`).expect(200);
    expect(Array.isArray(java.body)).toBe(true);
    const javaEmails = java.body.map((c: { email: string }) => c.email);
    const dotnetEmails = dotnet.body.map((c: { email: string }) => c.email);
    expect(javaEmails).toContain('java.fixture@example.com');
    expect(javaEmails).not.toContain('dotnet.fixture@example.com');
    expect(dotnetEmails).toContain('dotnet.fixture@example.com');
    // No overlap between the two requirements' candidate sets.
    expect(javaEmails.filter((e: string) => dotnetEmails.includes(e))).toHaveLength(0);
  });

  it('adds a candidate under a requirement and dedups within it (§11)', async () => {
    const body = { firstName: 'Nadia', lastName: 'Khan', email: 'nadia.khan@example.com', linkedin: 'https://linkedin.com/in/nadia', source: 'LINKEDIN' };
    const first = await post(`/api/v1/requirements/${javaReq}/candidates`, body).expect(201);
    expect(first.body.deduped).toBe(false);
    expect(first.body.candidate.requirementId).toBeTruthy();

    // Same person again → deduped, not a second row.
    const second = await post(`/api/v1/requirements/${javaReq}/candidates`, body).expect(201);
    expect(second.body.deduped).toBe(true);

    const list = await get(`/api/v1/requirements/${javaReq}/candidates`).expect(200);
    expect(list.body.filter((c: { email: string }) => c.email === 'nadia.khan@example.com')).toHaveLength(1);
  });

  it('runs AI sourcing per requirement and exposes status (§9, §16)', async () => {
    const job = await post(`/api/v1/requirements/${javaReq}/ai-job`).expect(201);
    expect(['QUEUED', 'RUNNING']).toContain(job.body.status);
    expect(job.body.reqId).toBe(javaReq);
    const status = await get(`/api/v1/requirements/${javaReq}/sourcing/status`).expect(200);
    expect(status.body).toHaveProperty('currentStep');
  });

  it('generates the next sequential REQ_ID on create', async () => {
    const existing = await get('/api/v1/requirements').expect(200);
    const highest = Math.max(...existing.body.map((r: { reference: string }) => seqOf(r.reference)));
    const created = await post('/api/v1/requirements', {
      title: 'Platform Engineer', clientName: 'Fixture Client', location: 'Remote', remote: true,
      employmentType: 'C2C', priority: 'HIGH', openings: 1, skills: ['Go', 'Kubernetes'], currency: 'USD',
    }).expect(201);
    const yy = String(new Date().getUTCFullYear() % 100).padStart(2, '0');
    expect(created.body.reference).toMatch(new RegExp(`^RQ-${yy}-\\d{7}$`));
    // Next in sequence after the requirements already on file.
    expect(seqOf(created.body.reference)).toBe(highest + 1);
  });
});
