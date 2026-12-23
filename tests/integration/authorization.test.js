import { randomBytes, randomUUID } from 'node:crypto';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app.js';
import { authenticate, requireRole } from '../../apps/api/src/middleware/auth.js';
import { createTestSchema } from './helpers/postgres.js';

const authConfig = { secret: randomBytes(32), ttl: '1h' };
const adminId = randomUUID();
const fanId = randomUUID();
const sign = (subject, options = {}, claims = {}) => jwt.sign(claims, authConfig.secret, {
  subject, issuer: 'krikbuzz-live', audience: 'krikbuzz-api', algorithm: 'HS256', expiresIn: '1h', ...options,
});
let database;
let app;

beforeAll(async () => {
  database = await createTestSchema();
  const result = await database.runScript('apps/api/src/db/migrate.js');
  expect(result.code, result.output).toBe(0);
  await database.pool.query(`INSERT INTO users (id, email, name, password_hash, role) VALUES
    ($1, 'admin@example.test', 'Test Admin', 'fixture-only', 'admin'),
    ($2, 'fan@example.test', 'Test Fan', 'fixture-only', 'fan')`, [adminId, fanId]);

  app = express();
  const verify = authenticate({ pool: database.pool, authConfig });
  for (const role of ['admin', 'fan']) {
    app.get(`/${role}`, verify, requireRole(role), (req, res) => res.json(req.user));
  }
});

afterAll(async () => { await database?.close(); });

it('issues tokens with a subject, issuer, audience and configured expiry and accepts them on the fan guard', async () => {
  const signup = await request(createApp({ pool: database.pool, authConfig })).post('/api/auth/signup')
    .send({ email: 'new-fan@example.test', name: 'New Fan', password: 'test-only-password' });
  expect(signup.status).toBe(201);
  const { token, user } = signup.body;
  const { header, payload } = jwt.decode(token, { complete: true });
  expect(header.alg).toBe('HS256');
  expect(payload).toMatchObject({ sub: user.id, iss: 'krikbuzz-live', aud: 'krikbuzz-api' });
  expect(payload.exp - payload.iat).toBe(3600);
  expect(payload).not.toHaveProperty('role');
  const protectedResponse = await request(app).get('/fan').set('Authorization', `Bearer ${token}`);
  expect(protectedResponse.status).toBe(200);
  expect(protectedResponse.body).toEqual(user);
});

it('rejects missing, malformed, expired, tampered, and otherwise invalid bearer credentials', async () => {
  const [header, payload, signature] = sign(adminId).split('.');
  const tampered = `${header}.${payload}.${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`;
  const headers = [
    'Basic invalid', 'Bearer invalid', `Bearer ${sign(adminId, { expiresIn: -60 })}`, `Bearer ${tampered}`,
    `Bearer ${sign(adminId, { algorithm: 'HS384' })}`, `Bearer ${sign(adminId, { issuer: 'wrong' })}`,
    `Bearer ${sign(adminId, { audience: 'wrong' })}`, `Bearer ${sign('not-a-uuid')}`,
    `Bearer ${sign(randomUUID())}`,
    `Bearer ${jwt.sign({ sub: adminId, iss: 'krikbuzz-live', aud: 'krikbuzz-api' }, authConfig.secret)}`,
  ];
  expect((await request(app).get('/admin')).status).toBe(401);
  for (const authorization of headers) {
    const response = await request(app).get('/admin').set('Authorization', authorization);
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  }
});

it('separates fan and admin roles, ignores a token role claim, and checks the current role on each request', async () => {
  const admin = `Bearer ${sign(adminId)}`;
  const fan = `Bearer ${sign(fanId, {}, { role: 'admin' })}`;
  expect((await request(app).get('/admin').set('Authorization', fan)).status).toBe(403);
  expect((await request(app).get('/fan').set('Authorization', fan)).status).toBe(200);
  expect((await request(app).get('/fan').set('Authorization', admin)).status).toBe(403);
  const authorized = await request(app).get('/admin').set('Authorization', admin);
  expect(authorized.status).toBe(200);
  expect(authorized.body).toEqual({ id: adminId, email: 'admin@example.test', name: 'Test Admin', role: 'admin' });

  await database.pool.query("UPDATE users SET role = 'fan' WHERE id = $1", [adminId]);
  expect((await request(app).get('/admin').set('Authorization', admin)).status).toBe(403);
});
