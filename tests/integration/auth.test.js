import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { verifyToken } from '../../apps/api/src/modules/auth/tokens.js';
import { createApp } from '../../apps/api/src/app.js';
import { createTestSchema } from './helpers/postgres.js';

const authConfig = { secret: randomBytes(32), ttl: '1h', fanTtl: '24h' };
const credentials = { email: 'fan@example.test', password: 'é'.repeat(36), name: 'Example Fan' };
let database;
let app;

beforeEach(async () => {
  database = await createTestSchema();
  const result = await database.runScript('apps/api/src/db/migrate.js');
  expect(result.code, result.output).toBe(0);
  app = createApp({ pool: database.pool, authConfig });
});

afterEach(async () => { await database?.close(); });

it('persists a normalized fan and returns only the public user projection at signup and login', async () => {
  const signup = await request(app).post('/api/auth/signup')
    .send({ ...credentials, email: '  FAN@example.test ', name: ' Example Fan ' });
  expect(signup.status).toBe(201);
  const { rows: [stored] } = await database.pool.query('SELECT * FROM users');
  expect(stored).toMatchObject({ email: credentials.email, name: credentials.name, role: 'fan' });
  expect(stored.password_hash).toMatch(/^\$2b\$12\$/);
  expect(stored.password_hash).not.toBe(credentials.password);
  const view = { id: stored.id, email: credentials.email, name: credentials.name, role: 'fan' };
  expect(signup.body).toEqual({ token: expect.any(String), user: view });
  expect(signup.headers['cache-control']).toBe('no-store');

  const login = await request(app).post('/api/auth/login').send({ email: ' FAN@example.test ', password: credentials.password });
  expect(login.status).toBe(200);
  expect(login.body).toEqual({ token: expect.any(String), user: view });
  for (const response of [signup, login]) {
    const { exp, iat } = verifyToken(response.body.token, authConfig);
    expect(exp - iat).toBe(86400);
  }
});

it('allows exactly one concurrent signup per normalized email', async () => {
  const results = await Promise.all([
    request(app).post('/api/auth/signup').send(credentials),
    request(app).post('/api/auth/signup').send({ ...credentials, email: ' FAN@EXAMPLE.TEST ' }),
  ]);
  expect(results.map(result => result.status).sort()).toEqual([201, 409]);
  expect(results.find(result => result.status === 409).body.error.code).toBe('EMAIL_IN_USE');
  await expect(database.pool.query('SELECT email FROM users')).resolves.toMatchObject({ rows: [{ email: credentials.email }] });
});

it('returns the same invalid-credentials response for a wrong password and an unknown account', async () => {
  expect((await request(app).post('/api/auth/signup').send(credentials)).status).toBe(201);
  const login = (email) => request(app).post('/api/auth/login').send({ email, password: 'wrong-password' });
  const [wrong, unknown] = await Promise.all([login(credentials.email), login('missing@example.test')]);
  expect(wrong.status).toBe(401);
  expect(unknown.status).toBe(401);
  expect(wrong.body).toEqual(unknown.body);
  expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');
});
