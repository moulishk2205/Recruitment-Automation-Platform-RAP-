import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../../apps/api/src/app.module';
import { buildValidationPipe } from '../../apps/api/src/common/pipes/validation-pipe.factory';
import { PaginationHeaderInterceptor } from '../../apps/api/src/common/interceptors/pagination-header.interceptor';
import { createCandidateUser, createUser, loginToken } from './fixtures';

describe('Portals — KB, billing, compliance reports, candidate self-service (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/ready'] });
    app.useGlobalPipes(buildValidationPipe());
    app.useGlobalInterceptors(new PaginationHeaderInterceptor());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  const token = (email: string): Promise<string> => loginToken(app, email);
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  it('Support KB: lists published articles, hides unpublished from non-managers', async () => {
    const support = await token('support@spairotech.com');
    for (const [title, published] of [['Fixture published article', true], ['Fixture draft article', false]] as const) {
      await request(app.getHttpServer())
        .post('/api/v1/support/kb')
        .set(auth(support))
        .send({ title, category: 'Fixture', body: 'Test fixture body.', published })
        .expect(201);
    }

    const t = await token('recruiter@spairotech.com');
    const res = await request(app.getHttpServer()).get('/api/v1/support/kb').set(auth(t)).expect(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.map((a: { title: string }) => a.title)).toEqual(['Fixture published article']);
    expect(res.body.every((a: { published: boolean }) => a.published)).toBe(true);
  });

  it('Billing: employer sees their own invoices; admin manages all', async () => {
    const admin = await token('admin@spairotech.com');
    const lineItems = [{ description: 'Fixture line', quantity: 1, unitAmount: 100 }];
    for (const organizationId of ['org-fixture-employer', 'org-fixture-other']) {
      await request(app.getHttpServer())
        .post('/api/v1/admin/billing/invoices')
        .set(auth(admin))
        .send({ organizationId, lineItems })
        .expect(201);
    }

    const { token: emp } = await createUser(app, admin, {
      email: 'billing.employer.fixture@example.com',
      firstName: 'Billing',
      lastName: 'Fixture',
      roles: ['EMPLOYER'],
      organizationId: 'org-fixture-employer',
    });
    const mine = await request(app.getHttpServer()).get('/api/v1/billing/me/invoices').set(auth(emp)).expect(200);
    expect(Array.isArray(mine.body)).toBe(true);
    expect(mine.body.length).toBe(1);
    expect(mine.body.every((i: { organizationId: string }) => i.organizationId === 'org-fixture-employer')).toBe(true);

    const all = await request(app.getHttpServer()).get('/api/v1/admin/billing/invoices').set(auth(admin)).expect(200);
    expect(all.headers['x-total-count']).toBe('2');
  });

  it('Billing RBAC: a recruiter cannot manage invoices', async () => {
    const rec = await token('recruiter@spairotech.com');
    await request(app.getHttpServer()).get('/api/v1/admin/billing/invoices').set(auth(rec)).expect(403);
  });

  it('Compliance reports: admin can pull the aggregate EEOC report', async () => {
    const admin = await token('admin@spairotech.com');
    const res = await request(app.getHttpServer()).get('/api/v1/analytics/compliance/eeoc').set(auth(admin)).expect(200);
    expect(res.body.kind).toBe('EEOC');
    expect(res.body.byWorkAuthorization).toBeDefined();
  });

  it('Candidate self-service: profile, job search, apply, applications', async () => {
    const admin = await token('admin@spairotech.com');
    const { token: cand } = await createCandidateUser(app, admin, 'self.service.fixture@example.com');
    await request(app.getHttpServer())
      .post('/api/v1/requirements')
      .set(auth(admin))
      .send({ title: 'Fixture Java Developer', clientName: 'Fixture Client', location: 'Remote', employmentType: 'C2C', openings: 1, openImmediately: true })
      .expect(201);

    const profile = await request(app.getHttpServer()).get('/api/v1/candidate/me/profile').set(auth(cand)).expect(200);
    expect(profile.body.email).toBe('self.service.fixture@example.com');

    const jobs = await request(app.getHttpServer()).get('/api/v1/candidate/jobs').set(auth(cand)).expect(200);
    expect(Array.isArray(jobs.body)).toBe(true);
    expect(jobs.body.length).toBeGreaterThan(0);

    const jobId = jobs.body[0].id;
    await request(app.getHttpServer()).post(`/api/v1/candidate/jobs/${jobId}/apply`).set(auth(cand)).expect(201);

    const apps = await request(app.getHttpServer()).get('/api/v1/candidate/me/applications').set(auth(cand)).expect(200);
    expect(apps.body.some((a: { requirementId: string }) => a.requirementId === jobId)).toBe(true);
  });

  it('Candidate ↔ recruiter messaging round-trips', async () => {
    const admin = await token('admin@spairotech.com');
    const { candidateId, token: cand } = await createCandidateUser(app, admin, 'messaging.fixture@example.com');
    await request(app.getHttpServer())
      .post('/api/v1/candidate/me/messages')
      .set(auth(cand))
      .send({ body: 'Hi, any update on my application?' })
      .expect(201);

    const rec = await token('recruiter@spairotech.com');
    const thread = await request(app.getHttpServer())
      .get(`/api/v1/candidate/${candidateId}/messages`)
      .set(auth(rec))
      .expect(200);
    expect(thread.body.length).toBeGreaterThan(0);
    expect(thread.body[0].body).toContain('any update');
  });
});
