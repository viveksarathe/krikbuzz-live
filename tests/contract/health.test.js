import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../apps/api/src/app.js';

describe('Stage 0 health contracts', () => {
  it('returns exactly the required health payload', async () => {
    const response = await request(createApp()).get('/api/health');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
  });
  it('keeps readiness separate when unconfigured', async () => {
    const response = await request(createApp()).get('/api/ready');
    expect(response.status).toBe(503);
  });
  it('reports readiness when dependency checks succeed', async () => {
    const response = await request(createApp({ checkReady: async () => true })).get('/api/ready');
    expect(response.body).toEqual({ status: 'ready' });
  });
  it('returns 503 when dependency check throws', async () => {
    const response = await request(createApp({ checkReady: async () => { throw new Error('internal'); } })).get('/api/ready');
    expect(response.status).toBe(503);
    expect(response.body).toEqual({ status: 'not_ready' });
  });
  it('returns 404 for unknown route', async () => {
    expect((await request(createApp()).get('/api/missing')).status).toBe(404);
  });
});
