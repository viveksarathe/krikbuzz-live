import { WebSocketServer } from 'ws';
import { send, wake } from './replay.js';

const channel = 'krikbuzz:events';

function parseUpgrade(request, origin) {
  const { origin: source, host } = request.headers;
  if (source && source !== origin && source !== 'http://' + host && source !== 'https://' + host) return null;
  if (!request.url.startsWith('/ws?')) return null;
  const url = new URL(request.url, 'http://localhost');
  if (url.pathname !== '/ws' || url.searchParams.getAll('matchId').length !== 1
      || url.searchParams.getAll('since').length > 1) return null;
  const matchId = url.searchParams.get('matchId');
  const cursor = url.searchParams.get('since') ?? '0';
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(matchId) || !/^[0-9]+$/.test(cursor)
      || !Number.isSafeInteger(Number(cursor))) return null;
  return { matchId, cursor: Number(cursor) };
}

export function attachRealtime(server, { pool, subscriber, origin, reconcileMs = 500, onViewers }) {
  const ws = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const rooms = new Map();
  let subscribed = false;
  let closed = false;
  let subscription = 0;

  function register(socket, { matchId, cursor }) {
    if (!rooms.has(matchId)) rooms.set(matchId, { matchId, pool, clients: new Set() });
    const room = rooms.get(matchId);
    function remove() {
      if (room.clients.delete(client) && !room.clients.size) {
        rooms.delete(matchId);
        onViewers?.(matchId, false);
      }
    }
    const client = {
      socket, cursor, alive: true, synced: false,
      close(code) {
        remove();
        socket.close(code);
      },
    };
    room.clients.add(client);
    if (room.clients.size === 1) onViewers?.(matchId, true);
    socket.on('pong', () => { client.alive = true; });
    socket.on('message', () => client.close(1008));
    socket.on('error', () => { remove(); socket.terminate(); });
    socket.on('close', remove);
    wake(room);
  }

  function upgrade(request, socket, head) {
    let params;
    try { params = parseUpgrade(request, origin); } catch { /* Invalid request target. */ }
    if (!params) {
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      return;
    }
    ws.handleUpgrade(request, socket, head, client => register(client, params));
  }

  function message(name, raw) {
    if (name !== channel) return;
    let event;
    try { event = JSON.parse(raw); } catch { return; }
    const room = rooms.get(event?.matchId);
    const { type, payload, eventId } = event ?? {};
    if (!room || payload?.matchId !== room.matchId || !eventId) return;
    if (type === 'ball' && payload.type === 'ball' && Number.isSafeInteger(payload.seq) && payload.seq > 0) {
      wake(room);
    } else if (['chat', 'leaderboard', 'commentary', 'innings_summary'].includes(type)) {
      const frame = JSON.stringify({ ...payload, type, eventId });
      for (const client of room.clients) send(client, frame);
    }
  }

  function reconcile() {
    for (const room of rooms.values()) wake(room);
  }
  function offline() {
    subscription++;
    subscribed = false;
  }
  async function subscribe() {
    const attempt = ++subscription;
    try {
      await subscriber.subscribe(channel);
      if (!closed && attempt === subscription) {
        subscribed = true;
        reconcile();
      }
    } catch {
      if (attempt === subscription) offline();
    }
  }

  server.on('upgrade', upgrade);
  subscriber?.on('message', message);
  subscriber?.on('close', offline);
  subscriber?.on('end', offline);
  subscriber?.on('ready', subscribe);
  if (subscriber) subscribe();
  const polling = setInterval(reconcile, reconcileMs);
  const refreshViewers = onViewers && setInterval(() => {
    for (const matchId of rooms.keys()) onViewers(matchId, true);
  }, 2000);
  const heartbeat = setInterval(() => {
    for (const room of rooms.values()) {
      for (const client of room.clients) {
        if (!client.alive) {
          client.socket.terminate();
          continue;
        }
        client.alive = false;
        client.socket.ping();
      }
    }
  }, 25000);

  return {
    ready: () => !closed && subscribed,
    close() {
      if (closed) return;
      closed = true;
      clearInterval(polling);
      clearInterval(heartbeat);
      clearInterval(refreshViewers);
      server.off('upgrade', upgrade);
      subscriber?.off('message', message);
      subscriber?.off('close', offline);
      subscriber?.off('end', offline);
      subscriber?.off('ready', subscribe);
      for (const room of rooms.values()) {
        onViewers?.(room.matchId, false);
        for (const client of room.clients) client.socket.terminate();
        room.clients.clear();
      }
      rooms.clear();
      ws.close();
    },
  };
}
