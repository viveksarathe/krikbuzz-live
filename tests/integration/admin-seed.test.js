import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app.js';
import { createTestSchema } from './helpers/postgres.js';

const email = 'provisioned@example.test';
const originalPassword = 'seed-test-original';
const differentPassword = 'seed-test-different';
let database;

beforeEach(async () => {
  database = await createTestSchema();
  const result = await database.runScript('apps/api/src/db/migrate.js');
  expect(result.code, result.output).toBe(0);
});

afterEach(async () => { await database?.close(); });

function runSeed(password = originalPassword, address = ` ${email.toUpperCase()} `) {
  return database.runScript('database/seeds/admin.js', undefined, { ADMIN_EMAIL: address, ADMIN_PASSWORD: password });
}

it('creates an admin and preserves its ID, role and original login on rerun with another password', async () => {
  const first = await runSeed();
  expect(first.code, first.output).toBe(0);
  const { rows: [original] } = await database.pool.query('SELECT * FROM users');
  expect(original).toMatchObject({ email, role: 'admin', password_hash: expect.stringMatching(/^\$2b\$12\$/) });
  expect(first.output).not.toContain(originalPassword);
  expect(first.output).not.toContain(original.password_hash);

  const repeated = await runSeed(differentPassword);
  expect(repeated.code, repeated.output).toBe(0);
  expect(repeated.output).not.toContain(differentPassword);
  await expect(database.pool.query('SELECT * FROM users')).resolves.toMatchObject({ rows: [original] });

  const app = createApp({ pool: database.pool, authConfig: { secret: randomBytes(32), ttl: '1h' } });
  const valid = await request(app).post('/api/auth/login').send({ email, password: originalPassword });
  expect(valid.status).toBe(200);
  expect(valid.body.user).toEqual({ id: original.id, email, name: 'Admin', role: 'admin' });
  expect((await request(app).post('/api/auth/login').send({ email, password: differentPassword })).status).toBe(401);
});

it('refuses an existing fan email and leaves the account unchanged', async () => {
  await database.pool.query(`INSERT INTO users (id, email, name, password_hash, role)
    VALUES (gen_random_uuid(), $1, 'Existing Fan', 'fixture-only', 'fan')`, [email]);
  const response = await runSeed();
  expect(response.code, response.output).toBe(1);
  expect(response.output).toContain('belongs to a fan');
  await expect(database.pool.query('SELECT role, password_hash FROM users'))
    .resolves.toMatchObject({ rows: [{ role: 'fan', password_hash: 'fixture-only' }] });
});

it('requires explicit valid credentials without echoing them', async () => {
  const response = await runSeed('short', '');
  expect(response.code, response.output).toBe(1);
  expect(response.output).toContain('ADMIN_EMAIL and ADMIN_PASSWORD');
  expect(response.output).not.toContain('short');
  await expect(database.pool.query('SELECT id FROM users')).resolves.toMatchObject({ rows: [] });
});
