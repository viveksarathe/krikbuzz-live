import { afterEach, expect, it, vi } from 'vitest';
import { installOfflineSupport } from '../../apps/web/offline-worker.js';

afterEach(() => vi.unstubAllGlobals());

it('uses one display tag and disables re-alerting for repeat deliveries', async () => {
  const handlers = new Map();
  const shown = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('location', { origin: 'http://127.0.0.1' });
  vi.stubGlobal('addEventListener', (name, handler) => handlers.set(name, handler));
  vi.stubGlobal('registration', { showNotification: shown });
  installOfflineSupport('test', ['/index.html']);
  function receive(data) {
    let pending;
    handlers.get('push')({ data: { json: () => data }, waitUntil: work => { pending = work; } });
    return pending;
  }
  const event = { seq: 8, runs: 32, wickets: 1, expiresAt: Date.now() + 2000 };
  await Promise.all([receive(event), receive(event), receive({})]);
  expect(shown.mock.calls).toEqual(Array.from({ length: 2 }, () => ['Wicket in Krikbuzz Live', {
    body: 'Score 32/1 · Ball 8', tag: 'krikbuzz-wicket-8', renotify: false, icon: '/icon-192.png',
  }]));
});
