import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../../apps/api/src/app.module';
import { buildValidationPipe } from '../../apps/api/src/common/pipes/validation-pipe.factory';

const BOOTSTRAP_PASSWORD = 'Passw0rd!23';

describe('Auth + RBAC (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/ready'] });
    app.useGlobalPipes(buildValidationPipe());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  const login = (email: string, password = BOOTSTRAP_PASSWORD) =>
    request(app.getHttpServer()).post('/api/v1/auth/login').send({ email, password });

  it('logs in a recruiter with the frontend-shaped body + refresh cookie', async () => {
    const res = await login('recruiter@spairotech.com').expect(200);
    expect(res.body.user.email).toBe('recruiter@spairotech.com');
    expect(res.body.tokens).toEqual(
      expect.objectContaining({ accessToken: expect.any(String), expiresIn: 900, tokenType: 'Bearer' }),
    );
    expect(res.body.mfaRequired).toBe(false);
    const setCookie = res.headers['set-cookie'];
    expect(String(setCookie)).toContain('rap_rt=');
    expect(String(setCookie).toLowerCase()).toContain('httponly');
  });

  it('rejects bad credentials with 401 INVALID_CREDENTIALS', async () => {
    const res = await login('recruiter@spairotech.com', 'nope').expect(401);
    expect(res.body.code).toBe('INVALID_CREDENTIALS');
  });

  it('returns the current user from /auth/me', async () => {
    const token = (await login('recruiter@spairotech.com')).body.tokens.accessToken;
    const res = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(res.body.roles).toEqual(['RECRUITER']);
  });

  it('enforces RBAC: recruiter cannot list users (403)', async () => {
    const token = (await login('recruiter@spairotech.com')).body.tokens.accessToken;
    const res = await request(app.getHttpServer())
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it('allows an admin to list users as a bare array with pagination headers', async () => {
    const token = (await login('admin@spairotech.com')).body.tokens.accessToken;
    const res = await request(app.getHttpServer())
      .get('/api/v1/users?pageSize=3')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBe(3);
    // Memory mode holds only the seven bootstrap login accounts.
    expect(res.headers['x-total-count']).toBe('7');
    expect(res.body[0].passwordHash).toBeUndefined();
  });

  it('refreshes the access token from the cookie', async () => {
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/v1/auth/login').send({ email: 'recruiter@spairotech.com', password: BOOTSTRAP_PASSWORD }).expect(200);
    const res = await agent.post('/api/v1/auth/refresh').expect(200);
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body.expiresIn).toBe(900);
  });
});
