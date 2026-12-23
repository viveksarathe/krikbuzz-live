import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app.js';

const app = createApp({ pool: {}, authConfig: { secret: randomBytes(32), ttl: '1h' } });
const credentials = { email: 'fan@example.test', password: 'fixture-password', name: 'Example Fan' };

it.each([
  ['signup', { ...credentials, email: 'bad-email' }],
  ['signup', { ...credentials, name: '   ' }],
  ['signup', { ...credentials, role: 'admin' }],
  ['signup', { ...credentials, password: 'é'.repeat(37) }],
  ['signup', { ...credentials, password: 'é'.repeat(3) }],
  ['login', { email: credentials.email }],
])('rejects invalid %s input before reaching PostgreSQL (%#)', async (route, body) => {
  const response = await request(app).post(`/api/auth/${route}`).send(body);
  expect(response.status).toBe(400);
  expect(response.body.error.code).toBe('INVALID_INPUT');
});
