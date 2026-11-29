import { INestApplication } from '@nestjs/common';
import request from 'supertest';

/**
 * Test-only fixtures for the e2e suites.
 *
 * Memory mode preloads nothing but the bootstrap login accounts, so every suite
 * creates the business data it needs through the public API. Nothing here is
 * used at runtime.
 */

/** Password of the bootstrap login accounts (in-memory user repository). */
export const BOOTSTRAP_PASSWORD = 'Passw0rd!23';

/** Password for accounts a test creates; satisfies the strong-password rule. */
export const FIXTURE_PASSWORD = 'Fixture-Passw0rd!';

export async function loginToken(
  app: INestApplication,
  email: string,
  password = BOOTSTRAP_PASSWORD,
): Promise<string> {
  const res = await request(app.getHttpServer())
    .post('/api/v1/auth/login')
    .send({ email, password })
    .expect(200);
  return res.body.tokens.accessToken as string;
}

/** Create a login account through `POST /users` (admin) and sign it in. */
export async function createUser(
  app: INestApplication,
  adminToken: string,
  user: {
    email: string;
    firstName: string;
    lastName: string;
    roles: string[];
    organizationId?: string;
  },
): Promise<{ id: string; token: string }> {
  const res = await request(app.getHttpServer())
    .post('/api/v1/users')
    .set({ Authorization: `Bearer ${adminToken}` })
    .send({ ...user, password: FIXTURE_PASSWORD })
    .expect(201);
  return { id: res.body.id as string, token: await loginToken(app, user.email, FIXTURE_PASSWORD) };
}

/**
 * A candidate who can use the self-service portal: a candidate record plus a
 * CANDIDATE login with the same email (the portal links them by email).
 */
export async function createCandidateUser(
  app: INestApplication,
  adminToken: string,
  email: string,
): Promise<{ candidateId: string; token: string }> {
  const candidate = await request(app.getHttpServer())
    .post('/api/v1/candidates')
    .set({ Authorization: `Bearer ${adminToken}` })
    .send({ firstName: 'Portal', lastName: 'Fixture', email })
    .expect(201);
  const { token } = await createUser(app, adminToken, {
    email,
    firstName: 'Portal',
    lastName: 'Fixture',
    roles: ['CANDIDATE'],
  });
  return { candidateId: candidate.body.id as string, token };
}
