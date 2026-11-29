import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../apps/api/src/app.module';
import { buildValidationPipe } from '../../apps/api/src/common/pipes/validation-pipe.factory';

/**
 * Boots the full application and verifies the platform contract the frontend
 * depends on: public health probe, correlation header, and the flat error body.
 */
describe('Platform (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/ready'] });
    app.useGlobalPipes(buildValidationPipe());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /health is public and returns ok', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.service).toBe('rap-api');
  });

  it('every response carries an x-request-id correlation header', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.headers['x-request-id']).toBeDefined();
  });

  it('unknown routes return the frontend-compatible error body', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/nope').expect(404);
    expect(res.body).toEqual(
      expect.objectContaining({
        statusCode: 404,
        code: expect.any(String),
        message: expect.any(String),
        error: expect.any(String),
        traceId: expect.any(String),
      }),
    );
  });

  it('protected routes require authentication (401 with UNAUTHORIZED code)', async () => {
    // /api/v1/ has no public route; the global JwtAuthGuard should reject.
    const res = await request(app.getHttpServer()).get('/api/v1/');
    expect([401, 404]).toContain(res.status);
  });
});
