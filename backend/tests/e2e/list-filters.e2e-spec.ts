import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../../apps/api/src/app.module';
import { buildValidationPipe } from '../../apps/api/src/common/pipes/validation-pipe.factory';
import { PaginationHeaderInterceptor } from '../../apps/api/src/common/interceptors/pagination-header.interceptor';
import { EmptyQueryMiddleware } from '../../apps/api/src/common/middleware/empty-query.middleware';

const PW = 'Passw0rd!23';

/**
 * Guards the empty-string filter bug: the frontend sends `?status=&search=` for
 * unselected dropdowns; those must not 400 the list endpoints.
 */
describe('List filters — empty-string params + interview scope (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    // EmptyQueryMiddleware normally applied via AppModule.configure(); apply
    // explicitly here so the behaviour is asserted regardless of harness order.
    app.use(new EmptyQueryMiddleware().use);
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/ready'] });
    app.useGlobalPipes(buildValidationPipe());
    app.useGlobalInterceptors(new PaginationHeaderInterceptor());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  let token: string;
  beforeAll(async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'recruiter@spairotech.com', password: PW });
    token = res.body.tokens.accessToken;
  });
  const auth = () => ({ Authorization: `Bearer ${token}` });

  it.each([
    '/api/v1/requirements?status=&search=',
    '/api/v1/candidates?status=&source=&search=',
    '/api/v1/interviews?status=&search=',
    '/api/v1/submissions?status=',
    '/api/v1/pipeline?stage=',
  ])('does not 400 on empty-string filters: %s', async (url) => {
    const res = await request(app.getHttpServer()).get(url).set(auth());
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it('supports the interview time scope (D2) separate from status', async () => {
    const upcoming = await request(app.getHttpServer())
      .get('/api/v1/interviews?scope=upcoming')
      .set(auth())
      .expect(200);
    const past = await request(app.getHttpServer())
      .get('/api/v1/interviews?scope=past')
      .set(auth())
      .expect(200);
    expect(Array.isArray(upcoming.body)).toBe(true);
    expect(Array.isArray(past.body)).toBe(true);
  });
});
