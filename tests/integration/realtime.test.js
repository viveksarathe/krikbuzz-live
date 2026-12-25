import { writeFile } from 'node:fs/promises';
import { EventEmitter, once } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import Redis from 'ioredis';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { advanceDelivery } from '../../apps/api/src/modules/match/service.js';
import { createPool } from '../../apps/api/src/db/pool.js';
import { attachRealtime } from '../../apps/api/src/realtime/hub.js';
import { dispatchBatch } from '../../apps/api/src/realtime/outbox.js';
import { createTestSchema } from './helpers/postgres.js';

let database;
let server;
let hub;
let subscriber;
let publisher;
let url;
const clients = new Set();

beforeEach(async () => {
  database = await createTestSchema();
  for (const path of ['apps/api/src/db/migrate.js', 'database/seeds/demo.js']) {
    const result = await database.runScript(path);
    expect(result.code, result.output).toBe(0);
  }
  const { TEST_REDIS_SOCKET, TEST_REDIS_URL } = process.env;
  if (TEST_REDIS_SOCKET || TEST_REDIS_URL) {
    const target = TEST_REDIS_SOCKET ? { path: TEST_REDIS_SOCKET } : TEST_REDIS_URL;
    publisher = new Redis(target);
    subscriber = new Redis(target);
  } else {
    subscriber = new EventEmitter();
    subscriber.subscribe = async () => 1;
  }
  server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const host = `127.0.0.1:${server.address().port}`;
  url = `ws://${host}/ws?matchId=demo`;
  hub = attachRealtime(server, { pool: database.pool, subscriber, origin: `http://${host}`, reconcileMs: 100 });
  await expect.poll(() => hub.ready()).toBe(true);
});

afterEach(async () => {
  for (const client of clients) client.close();
  clients.clear();
  await hub?.close();
  publisher?.disconnect();
  subscriber?.disconnect?.();
  publisher = undefined;
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  await database?.close();
});

function connect(since, address = url) {
  const socket = new WebSocket(`${address}&since=${since}`);
  const frames = [];
  clients.add(socket);
  socket.addEventListener('message', event => {
    frames.push({ data: JSON.parse(event.data), receivedAt: Date.now() });
  });
  return { socket, frames };
}

it.skipIf(!process.env.TEST_REDIS_SOCKET && !process.env.TEST_REDIS_URL)(
  'shares live delivery across two hubs and resumes from a failed hub through the survivor', async () => {
    const second = createServer();
    second.listen(0, '127.0.0.1');
    await once(second, 'listening');
    const secondAddress = '127.0.0.1:' + second.address().port;
    const secondUrl = `ws://${secondAddress}/ws?matchId=demo`;
    const secondSubscriber = publisher.duplicate();
    const survivor = attachRealtime(second, { pool: database.pool, subscriber: secondSubscriber,
      origin: `http://${secondAddress}`, reconcileMs: 100 });
    try {
      await expect.poll(() => survivor.ready()).toBe(true);
      const firstFans = Array.from({ length: 25 }, () => connect(0));
      const secondFans = Array.from({ length: 25 }, () => connect(0, secondUrl));
      const all = [...firstFans, ...secondFans];
      await expect.poll(() => all.filter(f => f.frames[0]?.data.type === 'sync_complete').length).toBe(50);

      const first = await play();
      await dispatchBatch(database.pool, publish);
      await expect.poll(() => all.filter(f => f.frames[1]?.data.seq === first.seq).length).toBe(50);
      for (const fan of all) {
        expect(fan.frames[1].receivedAt - Date.parse(first.committedAt)).toBeLessThanOrEqual(1000);
      }

      hub.close();
      secondSubscriber.disconnect();
      const missed = [await play(), await play()];
      await dispatchBatch(database.pool, publish);
      const resumed = connect(first.seq, secondUrl);
      await expect.poll(() => resumed.frames.map(frame => frame.data)).toEqual([
        ...missed, { type: 'sync_complete', lastSeq: missed.at(-1).seq },
      ]);
      await expect.poll(() => secondFans.filter(f => f.frames.at(-1)?.data.seq === missed.at(-1).seq).length).toBe(25);
      await secondSubscriber.connect();
      await expect.poll(() => survivor.ready()).toBe(true);
      const live = await play();
      await dispatchBatch(database.pool, publish);
      await expect.poll(() => resumed.frames.at(-1)?.data).toEqual(live);
      expect(resumed.frames.filter(frame => frame.data.type === 'ball').map(frame => frame.data.seq))
        .toEqual([...missed, live].map(ball => ball.seq));
    } finally {
      survivor.close();
      secondSubscriber.disconnect();
      await new Promise(resolve => second.close(resolve));
    }
  });

function play() {
  return advanceDelivery(database.pool, 'demo', ({ innings: { strikerId, nonStrikerId, bowlerId } }) => ({
    batterId: strikerId, nonStrikerId, bowlerId, batRuns: 1, extraRuns: 0, extraType: 'none',
  }));
}

async function publish(envelope) {
  if (publisher) return publisher.publish('krikbuzz:events', JSON.stringify(envelope));
  subscriber.emit('message', 'krikbuzz:events', JSON.stringify(envelope));
}

it('replays only missed balls on reconnect and recovers a lost final publication', async () => {
  const first = await play();
  const guest = connect(0);
  await expect.poll(() => guest.frames.map(frame => frame.data)).toMatchObject([
    first, { type: 'sync_complete', lastSeq: 1 },
  ]);
  const closed = once(guest.socket, 'close');
  guest.socket.close();
  await closed;
  const second = await play();
  const third = await play();
  const started = Date.now();
  const resumed = connect(1);
  await expect.poll(() => resumed.frames.map(frame => frame.data)).toMatchObject([
    second, third, { type: 'sync_complete', lastSeq: 3 },
  ]);
  const reconnectMs = resumed.frames[2].receivedAt - started;
  await dispatchBatch(database.pool, publish);
  const fourth = await play();
  const lost = [];
  await dispatchBatch(database.pool, async envelope => { lost.push(envelope.payload); });
  expect(lost).toEqual([fourth]);
  await expect.poll(() => resumed.frames.map(frame => frame.data)).toMatchObject([
    second, third, { type: 'sync_complete', lastSeq: 3 }, fourth,
  ]);
  console.log(JSON.stringify({ since: 1, replayed: 2, reconnectMs, recoveredLostSeq: fourth.seq }));
});

it('redelivers a published but unacknowledged event after dispatcher restart without repeating the ball', async () => {
  const guest = connect(0);
  await expect.poll(() => guest.frames[0]?.data.type).toBe('sync_complete');
  const ball = await play();
  const pool = database.pool;
  // Stop the first dispatcher precisely after the Redis publish and before the acknowledgement.
  const failed = {
    query(sql, values) {
      if (sql.includes('SET published_at')) throw new Error('Lost dispatcher before acknowledgement');
      return pool.query(sql, values);
    },
  };
  const notifications = [];
  async function record(event) {
    notifications.push(event.eventId);
    await publish(event);
  }
  await expect(dispatchBatch(failed, record)).rejects.toThrow('Lost dispatcher');
  await expect.poll(() => guest.frames.length).toBe(2);
  const { rows: [pending] } = await pool.query('SELECT * FROM outbox_events');
  expect(pending).toMatchObject({ published_at: null, lease_token: expect.any(String) });
  await pool.query("UPDATE outbox_events SET lease_until = now() - interval '1 second'");
  const restarted = createPool({ DATABASE_URL: pool.options.connectionString });
  try {
    await dispatchBatch(restarted, record);
    expect(notifications).toEqual([pending.id, pending.id]);
    await expect(pool.query('SELECT published_at FROM outbox_events'))
      .resolves.toMatchObject({ rows: [{ published_at: expect.any(Date) }] });
    const next = await play();
    await dispatchBatch(restarted, publish);
    await expect.poll(() => guest.frames.map(frame => frame.data)).toEqual([
      { type: 'sync_complete', lastSeq: 0 }, ball, next,
    ]);
  } finally {
    await restarted.end();
  }
});

function measure(guests, committed) {
  const latency = [];
  let misses = 0;
  let duplicates = 0;
  let failures = 0;
  for (const { socket, frames } of guests) {
    const seen = new Set();
    if (socket.readyState !== WebSocket.OPEN) failures++;
    for (const { data, receivedAt } of frames) {
      if (data.type === 'sync_complete') continue;
      const expected = committed[data.seq - 1];
      if (seen.has(data.seq)) {
        duplicates++;
        continue;
      }
      if (!expected || data.type !== 'ball' || data.seq !== seen.size + 1 || data.matchId !== expected.matchId
        || data.cycleId !== expected.cycleId || data.committedAt !== expected.committedAt) failures++;
      if (!expected) continue;
      seen.add(data.seq);
      latency.push(receivedAt - Date.parse(expected.committedAt));
    }
    misses += committed.length - seen.size;
  }
  latency.sort((a, b) => a - b);
  const percentile = p => latency[Math.ceil(p * latency.length) - 1] ?? null;
  return {
    deliveries: latency.length, misses, duplicates, failures, late: latency.filter(ms => ms >= 1000).length,
    latencyMs: { p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99), max: latency.at(-1) ?? null },
  };
}

it('delivers every live ball to 50 loopback WebSocket clients within one second', async () => {
  const guests = Array.from({ length: 50 }, () => connect(0));
  await expect.poll(() => guests.filter(({ frames }) => frames[0]?.data.type === 'sync_complete'
    && frames[0].data.lastSeq === 0).length, { timeout: 5000 }).toBe(guests.length);

  const extended = process.env.KRIKBUZZ_LOAD === '1';
  const count = extended ? 30 : 6;
  const committed = [];
  const start = performance.now();
  for (let i = 0; i < count; i++) {
    if (extended && i > 0) await delay(2000);
    committed.push(await play());
    await dispatchBatch(database.pool, publish);
  }
  // Allow the last delivery its full deadline, even if an earlier client stalled.
  const deadline = performance.now() + 1000;
  while (performance.now() < deadline && guests.some(({ frames }) => frames.length < count + 1)) {
    await delay(5);
  }
  const durationMs = Math.round(performance.now() - start);
  const report = {
    date: new Date().toISOString(), node: process.version, url, clients: guests.length, replicas: 1,
    commit: process.env.KRIKBUZZ_COMMIT ?? process.env.GITHUB_SHA ?? null,
    transport: publisher ? 'loopback WebSocket, PostgreSQL, Redis' : 'loopback WebSocket, PostgreSQL, in-process subscriber',
    clock: 'same-process Date.now minus pre-commit timestamp',
    command: `KRIKBUZZ_LOAD=${extended ? 1 : 0} npm run test:integration -- realtime.test.js`,
    durationMs, since: 0, lastSeq: committed.at(-1).seq, balls: count, ...measure(guests, committed),
  };
  if (process.env.KRIKBUZZ_REPORT) {
    await writeFile(process.env.KRIKBUZZ_REPORT, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  }
  console.log(JSON.stringify(report));
  expect(report).toMatchObject({ deliveries: guests.length * count, misses: 0, duplicates: 0, failures: 0, late: 0 });
  for (const { frames } of guests) {
    expect(frames.slice(1).map(frame => frame.data)).toEqual(committed);
  }
}, 90000);
