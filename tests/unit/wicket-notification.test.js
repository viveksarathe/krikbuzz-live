import { afterEach, expect, it, vi } from 'vitest';
import { installOfflineSupport } from '../../apps/web/offline-worker.js';

afterEach(() => vi.unstubAllGlobals());

it('shows a valid push once and ignores an expired or malformed delivery', async () => {
  const handlers = new Map();
  const cached = new Map();
  const shown = vi.fn();
  vi.stubGlobal('location', { origin: 'http://127.0.0.1' });
  vi.stubGlobal('addEventListener', (name, handler) => handlers.set(name, handler));
  vi.stubGlobal('registration', { showNotification: shown });
  vi.stubGlobal('caches', { open: async () => ({
    match: key => cached.get(key),
    put: (key, value) => cached.set(key, value),
    keys: () => [...cached.keys()],
  }) });
  installOfflineSupport('test', ['/index.html']);
  function receive(data) {
    const completion = Promise.withResolvers();
    handlers.get('push')({ data: { json: () => data }, waitUntil: completion.resolve });
    return completion.promise;
  }
  const event = { seq: 8, runs: 32, wickets: 1, expiresAt: Date.now() + 2000 };
  await Promise.all([receive(event), receive(event), receive({ ...event, seq: 7, expiresAt: 0 }), receive({})]);
  expect(shown).toHaveBeenCalledExactlyOnceWith('Wicket in Krikbuzz Live', {
    body: 'Score 32/1 · Ball 8', tag: 'krikbuzz-wicket-8', icon: '/icon-192.png',
  });
});
