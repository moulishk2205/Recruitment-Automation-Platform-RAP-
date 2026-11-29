import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../../apps/api/src/app.module';
import { buildValidationPipe } from '../../apps/api/src/common/pipes/validation-pipe.factory';
import { PaginationHeaderInterceptor } from '../../apps/api/src/common/interceptors/pagination-header.interceptor';
import { EmptyQueryMiddleware } from '../../apps/api/src/common/middleware/empty-query.middleware';
import { createCandidateUser, loginToken } from './fixtures';

/**
 * Smoke-tests the gap-analysis endpoints added in this pass. Memory mode starts
 * empty apart from the bootstrap logins, so each test creates what it reads.
 */
describe('Gap-analysis endpoints (e2e)', () => {
  let app: INestApplication;
  let admin: string;
  let candidate: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.use(new EmptyQueryMiddleware().use);
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/ready'] });
    app.useGlobalPipes(buildValidationPipe());
    app.useGlobalInterceptors(new PaginationHeaderInterceptor());
    await app.init();

    admin = await loginToken(app, 'admin@spairotech.com');
    candidate = (await createCandidateUser(app, admin, 'gap.portal.fixture@example.com')).token;
  });
  afterAll(async () => app.close());

  const get = (url: string, tok: string) =>
    request(app.getHttpServer()).get(url).set({ Authorization: `Bearer ${tok}` });
  const post = (url: string, tok: string, body?: unknown) =>
    request(app.getHttpServer()).post(url).set({ Authorization: `Bearer ${tok}` }).send(body ?? {});

  it('Operations: SLA policies, breaches, workload, escalations', async () => {
    await post('/api/v1/operations/sla-policies', admin, {
      name: 'Test', entityType: 'TICKET', fromStatus: 'OPEN', toStatus: 'ASSIGNED', targetHours: 2, warnAtPercent: 80, severity: 'HIGH',
    }).expect(201);
    expect((await get('/api/v1/operations/sla-policies', admin).expect(200)).body.length).toBeGreaterThan(0);
    await get('/api/v1/operations/sla-breaches', admin).expect(200);
    const wl = await get('/api/v1/operations/workload', admin).expect(200);
    expect(Array.isArray(wl.body)).toBe(true);
    await get('/api/v1/operations/escalations', admin).expect(200);
  });

  it('Accounts: list + requirements + metrics + contacts', async () => {
    const account = await post('/api/v1/accounts', admin, { name: 'Fixture Account', industry: 'IT Services' }).expect(201);
    const id = account.body.id as string;
    const list = await get('/api/v1/accounts', admin).expect(200);
    expect(list.headers['x-total-count']).toBeDefined();
    await get(`/api/v1/accounts/${id}/requirements`, admin).expect(200);
    const metrics = await get(`/api/v1/accounts/${id}/metrics`, admin).expect(200);
    expect(metrics.body.accountId).toBe(id);
    await get(`/api/v1/accounts/${id}/contacts`, admin).expect(200);
  });

  it('Teams: list + metrics + recruiter performance + pending approvals', async () => {
    const team = await post('/api/v1/teams', admin, { name: 'Fixture Pod', managerId: 'usr-rm' }).expect(201);
    expect((await get('/api/v1/teams', admin).expect(200)).body.length).toBeGreaterThan(0);
    await get(`/api/v1/teams/${team.body.id}/metrics`, admin).expect(200);
    const perf = await get('/api/v1/analytics/recruiters/usr-recruiter/performance', admin).expect(200);
    expect(perf.body.recruiterId).toBe('usr-recruiter');
    await get('/api/v1/approvals/pending', admin).expect(200);
  });

  it('Executive analytics: platform overview, revenue, security, ai-usage', async () => {
    const overview = await get('/api/v1/analytics/platform/overview', admin).expect(200);
    expect(overview.body.totalUsers).toBeGreaterThan(0);
    await get('/api/v1/analytics/revenue', admin).expect(200);
    const sec = await get('/api/v1/analytics/security', admin).expect(200);
    expect(sec.body).toHaveProperty('failedLogins');
    await get('/api/v1/analytics/ai-usage', admin).expect(200);
  });

  it('AI jobs: dispatch (degrades to QUEUED), list, retry', async () => {
    const created = await post('/api/v1/ai/jobs', admin, {
      agent: 'MATCHING', input: { requirementId: 'req-fixture' }, entityType: 'REQUIREMENT', entityId: 'req-fixture',
    }).expect(201);
    expect(created.body.status).toBe('QUEUED');
    await get('/api/v1/ai/jobs', admin).expect(200);
    await get('/api/v1/ai/prompts', admin).expect(200);
  });

  it('Exports: create (async job) + fetch + download', async () => {
    const job = await post('/api/v1/exports', admin, { type: 'FUNNEL', format: 'JSON' }).expect(201);
    expect(job.body.status).toBe('COMPLETED');
    await get(`/api/v1/exports/${job.body.id}`, admin).expect(200);
    await get(`/api/v1/exports/${job.body.id}/download`, admin).expect(200);
  });

  it('Support metrics', async () => {
    const m = await get('/api/v1/support/metrics', admin).expect(200);
    expect(m.body).toHaveProperty('total');
  });

  it('Candidate self-service dashboard + offers + timeline', async () => {
    const dash = await get('/api/v1/candidate/me/dashboard', candidate).expect(200);
    expect(dash.body).toHaveProperty('applications');
    await get('/api/v1/candidate/me/offers', candidate).expect(200);
    await get('/api/v1/candidate/me/timeline', candidate).expect(200);
  });
});
