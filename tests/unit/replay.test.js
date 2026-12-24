import { EventEmitter } from 'node:events';
import { afterEach, expect, it, vi } from 'vitest';
import { attachRealtime } from '../../apps/api/src/realtime/hub.js';

vi.mock('ws', () => ({
  WebSocket: { OPEN: 1 },
  WebSocketServer: class {
    handleUpgrade(_request, socket, _head, accept) { accept(socket); }
    close() {}
  },
}));

const ball = seq => ({ type: 'ball', matchId: 'demo', seq });
let hub;
afterEach(() => {
  hub?.close();
  vi.useRealTimers();
});

function setup(reconcileMs = 500) {
  const server = new EventEmitter();
  const subscriber = Object.assign(new EventEmitter(), { subscribe: vi.fn().mockResolvedValue(1) });
  const history = [ball(1), ball(2)];
  const pool = { query: vi.fn(async (sql, [, since, through]) => ({
    rows: sql.includes('FROM balls')
      ? history.slice(since, through).map(event_payload => ({ event_payload }))
      : [{ id: 'demo', lastSeq: history.length, innings: null }],
  })) };
  hub = attachRealtime(server, { pool, subscriber, reconcileMs });
  function connect(since = 0) {
    const frames = [];
    const socket = Object.assign(new EventEmitter(), {
      readyState: 1, bufferedAmount: 0, frames, ping: vi.fn(),
      send: text => frames.push(JSON.parse(text)),
      close: vi.fn(), terminate: vi.fn(),
    });
    server.emit('upgrade', { url: '/ws?matchId=demo&since=' + since, headers: { host: 'localhost' } }, socket, null);
    return socket;
  }
  function publish(seq) {
    subscriber.emit('message', 'krikbuzz:events', JSON.stringify({
      eventId: String(seq), matchId: 'demo', type: 'ball', payload: ball(seq),
    }));
  }
  return { pool, history, connect, publish, subscriber, server };
}

it('drains arrivals during a blocked read before sync and fills later gaps once', async () => {
  const { pool, history, connect, publish } = setup();
  const page = Promise.withResolvers();
  pool.query.mockImplementationOnce(async () => ({ rows: [{ id: 'demo', lastSeq: 2, innings: null }] }));
  pool.query.mockImplementationOnce(() => page.promise);
  const socket = connect(1);
  await vi.waitFor(() => expect(pool.query.mock.calls.filter(([sql]) => sql.includes('FROM balls'))).toHaveLength(1));
  history.push(ball(3), ball(4));
  publish(4);
  publish(4);
  publish(3);
  expect(socket.frames).toEqual([]);
  page.resolve({ rows: [{ event_payload: ball(2) }] });
  await vi.waitFor(() => expect(socket.frames).toEqual([ball(2), ball(3), ball(4), { type: 'sync_complete', lastSeq: 4 }]));
  history.push(ball(5), ball(6));
  publish(6);
  publish(2);
  await vi.waitFor(() => expect(socket.frames.slice(4)).toEqual([ball(5), ball(6)]));
});

it('reconciles a missing tail once per room, rejects a future cursor and removes closed clients', async () => {
  vi.useFakeTimers();
  const { pool, history, connect, server, subscriber } = setup();
  const first = connect(2);
  const second = connect(2);
  const future = connect(3);
  await vi.advanceTimersByTimeAsync(0);
  expect(future.frames[0]).toMatchObject({ type: 'error', code: 'FUTURE_CURSOR' });
  expect(future.close).toHaveBeenCalledWith(1008);
  pool.query.mockClear();
  history.push(ball(3));
  await vi.advanceTimersByTimeAsync(500);
  expect(first.frames.at(-1)).toEqual(ball(3));
  expect(second.frames.at(-1)).toEqual(ball(3));
  expect(pool.query.mock.calls.filter(([sql]) => sql.includes('FROM balls'))).toHaveLength(1);
  first.emit('close');
  second.emit('close');
  pool.query.mockClear();
  await vi.advanceTimersByTimeAsync(500);
  expect(pool.query).not.toHaveBeenCalled();
  hub.close();
  expect(server.listenerCount('upgrade')).toBe(0);
  expect(subscriber.listenerCount('message')).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
});

it('fails closed on corrupt history, excessive buffering and a missed heartbeat', async () => {
  vi.useFakeTimers();
  const { history, connect } = setup();
  history[1] = ball(3);
  const gap = connect();
  await vi.advanceTimersByTimeAsync(0);
  expect(gap.close).toHaveBeenCalledWith(1011);
  expect(gap.frames.some(frame => frame.seq === 3)).toBe(false);
  history[1] = ball(2);
  const slow = connect();
  slow.bufferedAmount = 1024 * 1024;
  const idle = connect(2);
  await vi.advanceTimersByTimeAsync(0);
  expect(slow.close).toHaveBeenCalledWith(1013);
  expect(slow.frames).toEqual([]);
  await vi.advanceTimersByTimeAsync(50000);
  expect(idle.ping).toHaveBeenCalledTimes(1);
  expect(idle.terminate).toHaveBeenCalled();
});

it('rejects ambiguous cursors and foreign origins before querying history', () => {
  const { server, pool } = setup();
  for (const cursor of ['', '1e2', '-1', '1.5', '9007199254740992', '1&since=2']) {
    const socket = { end: vi.fn() };
    server.emit('upgrade', { url: '/ws?matchId=demo&since=' + cursor, headers: { host: 'localhost' } }, socket, null);
    expect(socket.end).toHaveBeenCalledWith(expect.stringContaining('400 Bad Request'));
  }
  const socket = { end: vi.fn() };
  server.emit('upgrade', { url: '/ws?matchId=demo', headers: { host: 'localhost', origin: 'https://other.test' } }, socket, null);
  expect(socket.end).toHaveBeenCalledWith(expect.stringContaining('400 Bad Request'));
  expect(pool.query).not.toHaveBeenCalled();
});

it('resubscribes and reconciles the lost tail without waiting for the next timer', async () => {
  vi.useFakeTimers();
  const { subscriber, history, connect } = setup();
  const guest = connect(2);
  await vi.advanceTimersByTimeAsync(0);
  expect(hub.ready()).toBe(true);
  subscriber.emit('close');
  expect(hub.ready()).toBe(false);
  history.push(ball(3));
  subscriber.emit('ready');
  await vi.advanceTimersByTimeAsync(0);
  expect(hub.ready()).toBe(true);
  expect(guest.frames).toEqual([{ type: 'sync_complete', lastSeq: 2 }, ball(3)]);
});

it('lets live and checkpoint clients progress while a shared historical page is blocked', async () => {
  vi.useFakeTimers();
  const { pool, history, connect, publish } = setup();
  const live = connect(2);
  await vi.advanceTimersByTimeAsync(0);
  const gate = Promise.withResolvers();
  const query = pool.query.getMockImplementation();
  pool.query.mockImplementation(async (sql, args) => {
    if (sql.includes('FROM balls') && args[1] === 0) await gate.promise;
    return query(sql, args);
  });
  const old = connect(0);
  await vi.advanceTimersByTimeAsync(0);
  expect(pool.query.mock.calls.some(([sql, args]) => sql.includes('FROM balls') && args[1] === 0)).toBe(true);
  history.push(ball(3));
  publish(3);
  const checkpoint = connect(3);
  await vi.advanceTimersByTimeAsync(0);
  expect(live.frames).toEqual([{ type: 'sync_complete', lastSeq: 2 }, ball(3)]);
  expect(checkpoint.frames).toEqual([{ type: 'sync_complete', lastSeq: 3 }]);
  expect(old.frames).toEqual([]);
  expect(pool.query.mock.calls.filter(([sql, args]) => sql.includes('FROM balls') && args[1] === 0)).toHaveLength(1);
  gate.resolve();
  await vi.advanceTimersByTimeAsync(0);
  expect(old.frames).toEqual([...history, { type: 'sync_complete', lastSeq: 3 }]);
});
