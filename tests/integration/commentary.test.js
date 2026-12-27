import { once } from 'node:events';
import { createServer } from 'node:http';
import Redis from 'ioredis';
import WebSocket from 'ws';
import { attachRealtime } from '../../apps/api/src/realtime/hub.js';
import { trackViewers, viewingSince } from '../../apps/api/src/realtime/viewers.js';
import request from 'supertest';
import { createApp } from '../../apps/api/src/app.js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createGenerator } from '../../apps/api/src/services/sarvam.js';
import { createLookahead } from '../../apps/api/src/modules/commentary/lookahead.js';
import { startCommentary } from '../../apps/api/src/modules/commentary/worker.js';
import { processBatch } from '../../apps/api/src/modules/commentary/service.js';
import { advanceDelivery, initializeMatch } from '../../apps/api/src/modules/match/service.js';
import { createTestSchema } from './helpers/postgres.js';
import { runDispatcher } from '../../apps/api/src/realtime/outbox.js';
import { summaryRequestType } from '../../apps/api/src/modules/summaries/service.js';

let database;
let scope;
let generate;

beforeEach(async () => {
  database = await createTestSchema();
  for (const file of ['apps/api/src/db/migrate.js', 'database/seeds/demo.js']) {
    const result = await database.runScript(file);
    expect(result.code, result.output).toBe(0);
  }
  const { cycleId } = await initializeMatch(database.pool, 'demo');
  scope = { matchId: 'demo', cycleId };
  generate = vi.fn(async facts => facts.map(({ seq, outcome }) => ({ seq, text: outcome + '.' })));
});

afterEach(async () => { await database?.close(); });

function play(changes = {}, wicket = false) {
  return advanceDelivery(database.pool, 'demo', ({ innings: { strikerId, nonStrikerId, bowlerId } }) => ({
    batterId: strikerId, nonStrikerId, bowlerId, batRuns: 0, extraRuns: 0, extraType: 'none',
    ...(wicket ? { wicket: { type: 'bowled', batterId: strikerId } } : {}), ...changes,
  }));
}

function batch() {
  return processBatch(database.pool, generate, scope);
}

it('persists two grounded commentary lines exactly once and emits durable notifications', async () => {
  await play({ batRuns: 4, boundary: 4 });
  await play({ extraType: 'wide', extraRuns: 1 });
  expect(await batch()).toBe(2);
  expect(await batch()).toBe(0);
  expect(generate).toHaveBeenCalledTimes(1);
  expect(generate.mock.calls[0][0].map(fact => fact.seq)).toEqual([1, 2]);
  const { rows } = await database.pool.query('SELECT * FROM ball_commentary ORDER BY seq');
  expect(rows).toMatchObject([{ seq: '1', source: 'ai', text: expect.any(String) },
    { seq: '2', source: 'ai', text: expect.any(String) }]);
  expect(rows[0].text).toContain('4');
  expect(rows[1].text).toContain('1');
  const events = await database.pool.query("SELECT payload FROM outbox_events WHERE event_type = 'commentary'");
  expect(events.rows).toHaveLength(2);
  const app = createApp({ pool: database.pool });
  const path = '/api/matches/demo/commentary';
  const { body } = await request(app).get(path + '?since=0').expect(200);
  expect(body.commentary).toEqual(rows.map(row => ({
    ...scope, ballSeq: Number(row.seq), text: row.text, source: 'ai', model: row.model,
  })));
  expect(events.rows.map(row => row.payload)).toEqual(expect.arrayContaining(body.commentary));
  await request(app).get(path + '?since=1').expect(200, { commentary: [body.commentary[1]] });
});

it('waits for a partner until a lone pending delivery reaches the timeout', async () => {
  await play();
  expect(await batch()).toBe(0);
  expect(generate).not.toHaveBeenCalled();
  await database.pool.query("UPDATE balls SET committed_at = clock_timestamp() - interval '2500 milliseconds'");
  expect(await batch()).toBe(1);
  expect(generate).toHaveBeenCalledTimes(1);
});

it('flushes an odd innings tail immediately without combining it with the chase', async () => {
  await play({ batRuns: 2 });
  for (let i = 0; i < 10; i++) await play({}, true);
  for (let i = 0; i < 5; i++) expect(await batch()).toBe(2);
  await play();
  expect(await batch()).toBe(1);
  expect(generate.mock.calls.at(-1)[0]).toMatchObject([{ seq: 11 }]);
  await play();
  expect(await batch()).toBe(2);
  expect(generate.mock.calls.at(-1)[0]).toMatchObject([{ seq: 12 }, { seq: 13 }]);
});

it('rejects incomplete, repeated or invented provider outputs before writing and can retry safely', async () => {
  await play();
  await play();
  const first = { seq: 1, text: '0 runs.' };
  const second = { seq: 2, text: '0 runs.' };
  for (const answer of [[first], [first, first], [first, { ...second, seq: 9 }],
    [first, { ...second, templateId: 'invalid' }], [first, { ...second, text: 'invented' }]]) {
    generate.mockResolvedValueOnce(answer);
    await expect(batch()).rejects.toThrow();
  }
  generate.mockRejectedValueOnce(new Error('provider offline'));
  await expect(batch()).rejects.toThrow('provider offline');
  expect((await database.pool.query('SELECT seq FROM ball_commentary')).rows).toEqual([]);
  expect((await database.pool.query("SELECT id FROM outbox_events WHERE event_type = 'commentary'")).rows).toEqual([]);
  expect(await batch()).toBe(2);
});

it('allows scoring during a delayed provider call and deduplicates competing workers', async () => {
  await play();
  await play();
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  generate.mockImplementationOnce(async facts => {
    entered.resolve();
    await release.promise;
    return facts.map(({ seq, outcome }) => ({ seq, text: outcome + '.' }));
  });
  const delayed = batch();
  try {
    await entered.promise;
    expect(await play({ batRuns: 1 })).toMatchObject({ seq: 3, score: { runs: 1 } });
    expect(await batch()).toBe(2);
  } finally {
    release.resolve();
  }
  expect(await delayed).toBe(0);
  expect((await database.pool.query('SELECT seq FROM ball_commentary ORDER BY seq')).rows)
    .toEqual([{ seq: '1' }, { seq: '2' }]);
  expect((await database.pool.query("SELECT id FROM outbox_events WHERE event_type = 'commentary'")).rows)
    .toHaveLength(2);
});

const redis = process.env.TEST_REDIS_SOCKET ? { path: process.env.TEST_REDIS_SOCKET } : process.env.TEST_REDIS_URL;
it.skipIf(!redis)('recovers a backlog on worker startup and retries a failed batch in BullMQ', async () => {
  await play({ batRuns: 1 });
  await play({ batRuns: 2 });
  generate.mockRejectedValueOnce(new Error('Transient fixture error'));
  const worker = await startCommentary(database.pool, generate, {
    redis, model: 'fixture', queueName: 'test-' + scope.cycleId,
  });
  try {
    await expect.poll(async () => (await database.pool.query('SELECT seq FROM ball_commentary ORDER BY seq')).rows,
      { timeout: 10000 }).toEqual([{ seq: '1' }, { seq: '2' }]);
    expect(generate).toHaveBeenCalledTimes(2);
    expect(await batch()).toBe(0);
  } finally {
    await worker.close();
  }
}, 15000);

it.skipIf(!redis).each([401, 429])('respects a provider %i without immediately requesting the same batch', async status => {
  await play();
  await play();
  const request = vi.fn(async () => new Response('', { status, headers: { 'Retry-After': '120' } }));
  const adapter = createGenerator({ AI_MODE: 'sarvam', SARVAM_API_KEY: 'test-only', SARVAM_MODEL: 'test' }, request);
  const worker = await startCommentary(database.pool, adapter, {
    redis, model: 'fixture', queueName: 'test-' + scope.cycleId,
  });
  try {
    await expect.poll(() => request.mock.calls.length, { timeout: 5000 }).toBe(1);
    await expect.poll(worker.providerPaused).toBe(1);
    await database.pool.query(`
      INSERT INTO outbox_events (id, match_id, event_type, dedupe_key, payload)
      VALUES (gen_random_uuid(), 'demo', $1, 'cooldown-probe', '{}')`, [summaryRequestType]);
    const signal = new AbortController();
    const publish = vi.fn();
    const isPaused = vi.fn(worker.providerPaused);
    const summaryDispatcher = runDispatcher(database.pool, publish, signal.signal,
      { types: [summaryRequestType], isPaused, pollMs: 10 });
    try {
      await expect.poll(() => isPaused.mock.calls.length).toBeGreaterThan(1);
      expect(publish).not.toHaveBeenCalled();
      const { rows } = await database.pool.query('SELECT attempts, lease_token FROM outbox_events WHERE event_type = $1',
        [summaryRequestType]);
      expect(rows).toEqual([{ attempts: 0, lease_token: null }]);
    } finally {
      signal.abort();
      await summaryDispatcher;
    }
    await new Promise(resolve => setTimeout(resolve, 2200));
    expect(request).toHaveBeenCalledTimes(1);
    expect((await database.pool.query('SELECT seq FROM ball_commentary')).rows).toEqual([]);
  } finally {
    await worker.close();
  }
}, 10000);

it.skipIf(!redis)('bounds retries across scheduler jobs and moves on to later balls', async () => {
  for (let i = 0; i < 4; i++) await play();
  generate.mockImplementation(async facts => {
    if (facts[0].seq === 1) throw new Error('Permanently malformed batch');
    return facts.map(({ seq, outcome }) => ({ seq, text: outcome + '.' }));
  });
  const worker = await startCommentary(database.pool, generate, {
    redis, model: 'fixture', queueName: 'test-' + scope.cycleId,
  });
  try {
    await expect.poll(async () => (await database.pool.query(
      'SELECT seq, attempts FROM commentary_attempts ORDER BY seq')).rows, { timeout: 12000 })
      .toEqual([{ seq: '1', attempts: 3 }, { seq: '2', attempts: 3 }]);
    expect((await database.pool.query('SELECT seq FROM ball_commentary ORDER BY seq')).rows)
      .toEqual([{ seq: '3' }, { seq: '4' }]);
    expect(generate.mock.calls.filter(([facts]) => facts[0].seq === 1)).toHaveLength(3);
    expect(await batch()).toBe(0);
  } finally {
    await worker.close();
  }
}, 18000);

it.skipIf(!redis)('uses watched deliveries only across two hubs and keeps deterministic history', async () => {
  const presence = new Redis(redis);
  const servers = [];
  const sockets = [];
  let worker;
  function rows() {
    return database.pool.query('SELECT seq, source FROM ball_commentary ORDER BY seq').then(result => result.rows);
  }
  async function openViewer() {
    const server = createServer();
    const hub = attachRealtime(server, { pool: database.pool, onViewers: trackViewers(presence) });
    servers.push({ server, hub });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const socket = new WebSocket('ws://127.0.0.1:' + server.address().port + '/ws?matchId=demo&since=0');
    sockets.push(socket);
    await once(socket, 'open');
    return socket;
  }
  try {
    await play();
    await play();
    const first = await openViewer();
    await expect.poll(() => viewingSince(presence, 'demo')).not.toBe(Infinity);
    const second = await openViewer();
    await expect.poll(() => presence.zcard('krikbuzz:viewers:demo')).toBe(2);

    // The worker sees joined viewers now, but these deliveries precede their leases.
    await database.pool.query("UPDATE balls SET committed_at = committed_at - interval '1 second'");
    await database.pool.query(`
      INSERT INTO commentary_attempts (match_id, seq, attempts, retry_at)
      VALUES ('demo', 1, 3, now() + interval '1 hour')`);
    worker = await startCommentary(database.pool, generate, {
      redis, model: 'fixture', viewerOnly: true, queueName: 'test-' + scope.cycleId,
    });
    await expect.poll(rows, { timeout: 5000 }).toEqual([
      { seq: '1', source: 'fallback' }, { seq: '2', source: 'fallback' },
    ]);
    expect(generate).not.toHaveBeenCalled();

    first.close();
    await expect.poll(() => presence.zcard('krikbuzz:viewers:demo')).toBe(1);
    await play();
    await play();
    await expect.poll(rows, { timeout: 5000 }).toHaveLength(4);
    expect((await rows()).slice(-2)).toEqual([{ seq: '3', source: 'ai' }, { seq: '4', source: 'ai' }]);
    expect(generate).toHaveBeenCalledTimes(1);

    generate.mockImplementationOnce(async facts => facts.map(({ seq, outcome }) => ({
      seq, text: 'Invented shot — ' + outcome + '.',
    })));
    await play();
    await play();
    await expect.poll(rows, { timeout: 5000 }).toHaveLength(6);
    expect((await rows()).slice(-2)).toEqual([{ seq: '5', source: 'fallback' }, { seq: '6', source: 'fallback' }]);
    expect(generate).toHaveBeenCalledTimes(2);
    const updates = await database.pool.query(
      "SELECT payload FROM outbox_events WHERE event_type = 'commentary' AND payload->>'ballSeq' IN ('5', '6') ORDER BY payload->>'ballSeq'");
    expect(updates.rows.map(row => row.payload)).toMatchObject([
      { ballSeq: 5, source: 'fallback', text: '0 runs. Score 0/0.' },
      { ballSeq: 6, source: 'fallback', text: '0 runs. Score 0/0.' },
    ]);

    second.close();
    await expect.poll(() => viewingSince(presence, 'demo')).toBe(Infinity);
    await play();
    await play();
    await expect.poll(rows, { timeout: 5000 }).toHaveLength(8);
    expect((await rows()).slice(-2)).toEqual([{ seq: '7', source: 'fallback' }, { seq: '8', source: 'fallback' }]);
    expect(generate).toHaveBeenCalledTimes(2);
    const app = createApp({ pool: database.pool });
    const { body } = await request(app).get('/api/matches/demo/commentary?since=6').expect(200);
    expect(body.commentary).toMatchObject([
      { ballSeq: 7, source: 'fallback', model: null }, { ballSeq: 8, source: 'fallback', model: null },
    ]);
  } finally {
    for (const socket of sockets) socket.terminate();
    for (const { server, hub } of servers) {
      hub.close();
      await new Promise(resolve => server.close(resolve));
    }
    await presence.quit();
    await worker?.close();
  }
}, 18000);

it.skipIf(!redis)('persists score updates while the viewer-only provider is rate limited', async () => {
  const presence = new Redis(redis);
  const record = trackViewers(presence);
  let worker;
  try {
    record('demo', true);
    await expect.poll(() => viewingSince(presence, 'demo')).not.toBe(Infinity);
    await play();
    await play();
    generate.mockRejectedValueOnce(Object.assign(new Error('Limited'), { status: 429, retryAfterMs: 60000 }));
    worker = await startCommentary(database.pool, generate, {
      redis, viewerOnly: true, queueName: 'test-' + scope.cycleId,
    });
    await expect.poll(worker.providerPaused, { timeout: 5000 }).toBe(1);
    await play();
    await play();
    await expect.poll(async () => (await database.pool.query(
      "SELECT count(*)::int AS count FROM ball_commentary WHERE source = 'fallback'")).rows[0].count,
    { timeout: 5000 }).toBe(4);
    expect(generate).toHaveBeenCalledTimes(1);
  } finally {
    record('demo', false);
    await presence.quit();
    await worker?.close();
  }
}, 12000);


it('prepares twelve lines privately and commits only the matching commentary with each delivery', async () => {
  generate.mockImplementationOnce(async facts => facts.map(({ seq, outcome }, index) => ({
    seq, text: index === 1 ? 'Invented shot — ' + outcome + '.' : outcome + '.',
  })));
  const lookahead = createLookahead({
    generate, model: 'fixture', canGenerate: async () => true, onProviderError: vi.fn(),
  });
  const tick = async () => {
    const ball = await advanceDelivery(database.pool, scope.matchId, lookahead.choose);
    lookahead.afterCommit();
    return ball;
  };
  expect((await tick()).commentary).toMatchObject({ source: 'fallback', ballSeq: 1 });
  await lookahead.drain();
  const facts = generate.mock.calls[0][0];
  expect(facts.map(({ seq }) => seq)).toEqual(Array.from({ length: 12 }, (_, i) => i + 2));
  expect(facts[0]).toMatchObject({ batter: expect.any(String), bowler: expect.any(String) });
  const durable = await database.pool.query('SELECT seq FROM balls ORDER BY seq');
  expect(durable.rows.map(row => row.seq)).toEqual(['1']);

  const second = await tick();
  expect(second.commentary).toMatchObject({ source: 'ai', ballSeq: 2, text: facts[0].outcome + '.' });
  const third = await tick();
  expect(third.commentary).toMatchObject({ source: 'fallback', ballSeq: 3 });
  const { rows: [row] } = await database.pool.query("SELECT payload FROM outbox_events WHERE event_type = 'ball' AND payload->>'seq' = '2'");
  expect(row.payload.commentary).toEqual(second.commentary);

  await play();
  expect((await tick()).commentary).toMatchObject({ source: 'fallback', ballSeq: 5 });
  await lookahead.drain();
  expect(generate.mock.calls[1][0][0].seq).toBe(6);
});

it('does not wait for a late batch or attach any of its lines after playback starts', async () => {
  const gate = Promise.withResolvers();
  generate.mockImplementationOnce(async facts => {
    await gate.promise;
    return facts.map(({ seq, outcome }) => ({ seq, text: outcome + '.' }));
  });
  const lookahead = createLookahead({
    generate, model: 'fixture', canGenerate: async () => true, onProviderError: vi.fn(),
  });
  const tick = async () => {
    const ball = await advanceDelivery(database.pool, scope.matchId, lookahead.choose);
    lookahead.afterCommit();
    return ball;
  };
  await tick();
  try {
    expect((await tick()).commentary.source).toBe('fallback');
  } finally {
    gate.resolve();
    await lookahead.drain();
  }
  expect((await tick()).commentary.source).toBe('fallback');
});


it('keeps prepared AI lines after the last viewer leaves without requesting another batch', async () => {
  let watching = true;
  const hasViewers = async () => watching;
  const lookahead = createLookahead({
    generate, model: 'fixture', canGenerate: hasViewers, onProviderError: vi.fn(),
  });
  const tick = async () => {
    const ball = await advanceDelivery(database.pool, scope.matchId, lookahead.choose);
    lookahead.afterCommit();
    return ball;
  };
  await tick();
  await lookahead.drain();
  expect((await tick()).commentary.source).toBe('ai');

  watching = false;
  for (let i = 0; i < 14; i++) {
    const ball = await tick();
    if (ball.seq <= 13) {
      expect(ball.commentary).toMatchObject({ source: 'ai', model: 'fixture' });
    } else {
      expect(ball.commentary).toMatchObject({ source: 'fallback', model: null });
      expect(ball.commentary.text).toContain('Score ' + ball.score.runs + '/' + ball.score.wickets + '.');
    }
  }
  await lookahead.drain();
  expect(generate).toHaveBeenCalledTimes(1);
});
