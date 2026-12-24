import { createServer } from 'node:http';
import { once } from 'node:events';
import { randomBytes, randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import Redis from 'ioredis';
import { createServer as viteServer } from 'vite';
import { createTestSchema } from '../integration/helpers/postgres.js';
import { createApp } from '../../apps/api/src/app.js';
import { attachRealtime } from '../../apps/api/src/realtime/hub.js';
import { dispatchBatch } from '../../apps/api/src/realtime/outbox.js';
import { advanceDelivery } from '../../apps/api/src/modules/match/service.js';

const redisOptions = process.env.TEST_REDIS_SOCKET ? { path: process.env.TEST_REDIS_SOCKET } : process.env.TEST_REDIS_URL;
test.skip(!redisOptions || !process.env.TEST_DATABASE_URL, 'Requires dedicated test Redis and PostgreSQL');

test('a guest sees a real committed delivery and its player stats through Vite', async ({ page }) => {
  const database = await createTestSchema();
  const { pool } = database;
  const publisher = new Redis(redisOptions);
  const subscriber = new Redis(redisOptions);
  const api = createServer(createApp({ pool, authConfig: { secret: randomBytes(32), ttl: '1h' } }));
  let web;
  let hub;
  try {
    for (const file of ['apps/api/src/db/migrate.js', 'database/seeds/demo.js']) {
      const result = await database.runScript(file);
      expect(result.code, result.output).toBe(0);
    }
    api.listen(0, '127.0.0.1');
    await once(api, 'listening');
    const host = '127.0.0.1:' + api.address().port;
    web = await viteServer({
      root: 'apps/web',
      cacheDir: 'node_modules/.vite-' + randomUUID(),
      server: { port: 5201, strictPort: false, hmr: false, proxy: {
        '/api': 'http://' + host, '/ws': { target: 'ws://' + host, ws: true },
      } },
    });
    await web.listen();
    const origin = 'http://127.0.0.1:' + web.httpServer.address().port;
    hub = attachRealtime(api, { pool, subscriber, origin });
    await page.goto(origin);
    await expect(page.getByText('Live', { exact: true })).toBeVisible();
    const ball = await advanceDelivery(pool, 'demo', ({ innings }) => ({
      batterId: innings.strikerId, nonStrikerId: innings.nonStrikerId, bowlerId: innings.bowlerId,
      batRuns: 4, boundary: 4, extraRuns: 0, extraType: 'none',
    }));
    await dispatchBatch(pool, envelope => publisher.publish('krikbuzz:events', JSON.stringify(envelope)));
    await expect(page.getByText(ball.score.runs + '/0', { exact: true })).toBeVisible();
    await expect(page.getByText('Om Stone to Ari Vale')).toBeVisible();
    await page.getByRole('button', { name: 'Scorecard' }).click();
    await expect(page.getByRole('row', { name: /Ari Vale/ })).toContainText('4');
  } finally {
    await page.close();
    hub?.close();
    publisher.disconnect();
    subscriber.disconnect();
    await web?.close();
    if (api.listening) await new Promise(resolve => api.close(resolve));
    await database.close();
  }
});
