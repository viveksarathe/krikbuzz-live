export function installOfflineSupport(version, assets) {
  const worker = globalThis;
  const prefix = 'krikbuzz-shell-';
  const name = prefix + version;
  const cacheStorage = worker.caches;
  const allowed = new Set(assets.map(path => new URL(path, worker.location.origin).href));

  worker.addEventListener('install', event => {
    const requests = assets.map(path => new Request(path, { cache: 'reload', redirect: 'error' }));
    event.waitUntil(cacheStorage.open(name).then(cache => cache.addAll(requests)));
  });
  worker.addEventListener('activate', event => {
    event.waitUntil(cacheStorage.keys().then(async keys => {
      await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== name)
        .map(key => cacheStorage.delete(key)));
      await worker.clients.claim();
    }));
  });
  worker.addEventListener('fetch', event => {
    const { request } = event;
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.origin !== worker.location.origin ||
        url.pathname === '/api' || url.pathname.startsWith('/api/') || url.pathname === '/ws') return;
    if (url.pathname === '/manifest.webmanifest') {
      event.respondWith(fetch(request).catch(async () => (await cacheStorage.open(name)).match(request)));
    } else if (request.mode === 'navigate') {
      event.respondWith(fetch(request).catch(async () => (await cacheStorage.open(name)).match('/index.html')));
    } else if (allowed.has(request.url)) {
      event.respondWith(cacheStorage.open(name).then(async cache => (await cache.match(request)) ?? fetch(request)));
    }
  });

  worker.addEventListener('push', event => {
    let data;
    try { data = event.data?.json(); } catch { return; }
    if (!data || !Number.isSafeInteger(data.seq) || data.seq < 1 ||
        !Number.isSafeInteger(data.runs) || data.runs < 0 ||
        !Number.isSafeInteger(data.wickets) || data.wickets < 1 || data.wickets > 10) return;
    // Reuse the tag instead of completing a user-visible push without showing anything.
    // The provider TTL and topic handle expiry and coalescing before device delivery.
    event.waitUntil(worker.registration.showNotification('Wicket in Krikbuzz Live', {
      body: `Score ${data.runs}/${data.wickets} · Ball ${data.seq}`,
      tag: `krikbuzz-wicket-${data.seq}`, renotify: false, icon: '/icon-192.png',
    }));
  });
  worker.addEventListener('notificationclick', event => {
    if (!event.notification.tag.startsWith('krikbuzz-wicket-')) return;
    event.notification.close();
    event.waitUntil(worker.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windows => {
      const home = windows.find(client => client.url === worker.location.origin + '/');
      return home ? home.focus() : worker.clients.openWindow('/');
    }));
  });
}
