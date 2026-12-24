import { randomBytes, randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../apps/api/src/app.js';
import { issueToken } from '../../apps/api/src/modules/auth/tokens.js';
import { initializeMatch } from '../../apps/api/src/modules/match/service.js';
import { createTestSchema } from './helpers/postgres.js';

const authConfig = { secret: randomBytes(32), ttl: '1h' };
const path = '/api/matches/demo/chat';
const target = process.env.TEST_REDIS_SOCKET ? { path: process.env.TEST_REDIS_SOCKET } : process.env.TEST_REDIS_URL;
let database;
let cycleId;
let redis;
let apps;
let moderate;

async function user(role = 'fan') {
  const userId = randomUUID();
  await database.pool.query(`INSERT INTO users (id, email, name, password_hash, role)
    VALUES ($1, $2, 'Ari', 'fixture-only', $3)`, [userId, `${userId}@example.test`, role]);
  return { userId, token: issueToken(userId, authConfig) };
}

function send(fan, text, instance = 0) {
  return request(apps[instance]).post(path).set('Authorization', `Bearer ${fan.token}`).send({ text });
}

describe.skipIf(!target)('chat with PostgreSQL and Redis', () => {
  beforeEach(async () => {
    database = await createTestSchema();
    for (const file of ['apps/api/src/db/migrate.js', 'database/seeds/demo.js']) {
      const result = await database.runScript(file);
      expect(result.code, result.output).toBe(0);
    }
    ({ cycleId } = await initializeMatch(database.pool, 'demo'));
    moderate = vi.fn(async () => true);
    redis = [new Redis(target), new Redis(target)];
    apps = redis.map(client => createApp({ pool: database.pool, authConfig, redis: client, moderate }));
  });

  afterEach(async () => {
    redis?.forEach(client => client.disconnect());
    await database?.close();
  });

  it('persists only approved messages and exposes the same message to guests and the outbox', async () => {
    const fan = await user();
    moderate.mockResolvedValueOnce(false);
    await send(fan, 'Rejected fixture').expect(422);
    const response = await send(fan, '  Great shot!  ').expect(201);
    expect(response.body).toMatchObject({ id: expect.any(String), matchId: 'demo', cycleId, userId: fan.userId,
      name: 'Ari', text: 'Great shot!', createdAt: expect.any(String) });
    expect(moderate).toHaveBeenLastCalledWith('Great shot!');
    await request(apps[1]).get(path).expect(200, { messages: [response.body], nextBefore: null });
    const { rows } = await database.pool.query('SELECT * FROM chat_messages');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: response.body.id, text: 'Great shot!', user_id: fan.userId, cycle_id: cycleId });
    const outbox = await database.pool.query("SELECT payload FROM outbox_events WHERE event_type = 'chat'");
    expect(outbox.rows).toEqual([{ payload: response.body }]);
  });

  it('requires a fan and validates text before moderation and storage', async () => {
    await request(apps[0]).post(path).send({ text: 'Hello' }).expect(401);
    await send(await user('admin'), 'Hello').expect(403);
    const fan = await user();
    for (const text of ['', '  ', 'a'.repeat(301), 'bad\u0000input', 'bad\ninput', 1, null]) {
      await send(fan, text).expect(400);
    }
    await request(apps[0]).post('/api/matches/missing/chat').set('Authorization', `Bearer ${fan.token}`)
      .send({ text: 'Hello' }).expect(404);
    await request(apps[1]).get('/api/matches/missing/chat').expect(404);
    expect(moderate).not.toHaveBeenCalled();
    await send(fan, 'a'.repeat(300)).expect(201);
  });

  it('counts rejected and unavailable attempts against one user across instances', async () => {
    const fan = await user();
    moderate.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('provider unavailable'))
      .mockResolvedValueOnce(undefined);
    await send(fan, 'Rejected', 0).expect(422);
    await send(fan, 'Unavailable', 1).expect(503);
    await send(fan, 'Malformed result', 0).expect(503);
    await send(fan, 'Approved one', 1).expect(201);
    await send(fan, 'Approved two', 0).expect(201);
    const blocked = await send(fan, 'Denied by rate limit', 1).expect(429);
    const retry = Number(blocked.headers['retry-after']);
    expect(Number.isInteger(retry)).toBe(true);
    expect(retry).toBeGreaterThan(0);
    expect(retry).toBeLessThanOrEqual(10);
    expect(moderate).toHaveBeenCalledTimes(5);
    const { rows } = await database.pool.query('SELECT text FROM chat_messages ORDER BY text');
    expect(rows).toEqual([{ text: 'Approved one' }, { text: 'Approved two' }]);
    const outbox = await database.pool.query("SELECT payload->>'text' AS text FROM outbox_events WHERE event_type='chat' ORDER BY text");
    expect(outbox.rows).toEqual(rows);
    await send(await user(), 'Another fan', 1).expect(201);
  });

  it('admits exactly five simultaneous attempts across two Redis connections', async () => {
    const fan = await user();
    const attempts = Array.from({ length: 10 }, (_, index) => send(fan, `Ball ${index}`, index % 2));
    const results = await Promise.all(attempts);
    expect(results.map(result => result.status).sort()).toEqual([201, 201, 201, 201, 201, 429, 429, 429, 429, 429]);
    expect(moderate).toHaveBeenCalledTimes(5);
    const saved = await database.pool.query('SELECT id FROM chat_messages ORDER BY id');
    expect(saved.rows.map(row => row.id)).toEqual(results.filter(result => result.status === 201)
      .map(result => result.body.id).sort());
  });

  it('expires only attempts outside the sliding ten-second window', async () => {
    const fan = await user();
    const key = `chat:rate:${fan.userId}`;
    const [seconds, micros] = await redis[0].time();
    const now = Number(seconds) * 1000 + Math.floor(Number(micros) / 1000);
    await redis[0].zadd(key, now - 10000, 'expired', now - 8000, 'a', now - 7000, 'b', now - 6000, 'c', now - 5000, 'd');
    await redis[0].pexpire(key, 11000);
    await send(fan, 'Fresh attempt', 1).expect(201);
    await send(fan, 'Still limited', 0).expect(429);
    expect(await redis[0].zscore(key, 'expired')).toBeNull();
    expect(await redis[0].zcard(key)).toBe(5);
  });

  it('fails closed before moderation when the Redis connection is unavailable', async () => {
    const fan = await user();
    await redis[0].ping();
    const closed = new Promise(resolve => redis[0].once('end', resolve));
    redis[0].disconnect();
    await closed;
    await send(fan, 'Redis unavailable').expect(503);
    expect(moderate).not.toHaveBeenCalled();
    expect((await database.pool.query('SELECT id FROM chat_messages')).rows).toEqual([]);
  });

  it('refuses chat when a seeded match has no active cycle', async () => {
    const fan = await user();
    await database.pool.query(`INSERT INTO matches (id, home_team_id, away_team_id, status)
      SELECT 'scheduled', home_team_id, away_team_id, 'scheduled' FROM matches WHERE id = 'demo'`);
    const response = await request(apps[0]).post('/api/matches/scheduled/chat')
      .set('Authorization', `Bearer ${fan.token}`).send({ text: 'Hello' }).expect(409);
    expect(response.body.error.code).toBe('MATCH_NOT_LIVE');
    expect(moderate).not.toHaveBeenCalled();
  });

  it('rejects an approved message when the active cycle changed during moderation', async () => {
    const fan = await user();
    moderate.mockImplementationOnce(async () => {
      await database.pool.query("UPDATE match_cycles SET status = 'completed' WHERE id = $1", [cycleId]);
      await database.pool.query("UPDATE matches SET status = 'finished' WHERE id = 'demo'");
      await initializeMatch(database.pool, 'demo');
      return true;
    });
    const response = await send(fan, 'Old cycle').expect(409);
    expect(response.body.error.code).toBe('STALE_CYCLE');
    expect((await database.pool.query('SELECT id FROM chat_messages')).rows).toEqual([]);
    expect((await database.pool.query("SELECT id FROM outbox_events WHERE event_type='chat'")).rows).toEqual([]);
  });

  it('pages backwards through equal and sub-millisecond timestamps without losing messages', async () => {
    const fan = await user();
    const ids = [randomUUID(), randomUUID(), randomUUID(), randomUUID()].sort();
    for (const [index, id] of ids.entries()) {
      const timestamp = index < 2 ? '2026-01-01T00:00:00.000900Z' : '2026-01-01T00:00:00.000100Z';
      await database.pool.query(`INSERT INTO chat_messages (id, match_id, cycle_id, user_id, text, created_at)
        VALUES ($1, 'demo', $2, $3, 'Fixture', $4)`, [id, cycleId, fan.userId, timestamp]);
    }
    const first = await request(apps[0]).get(path + '?limit=2').expect(200);
    expect(first.body.messages.map(row => row.id)).toEqual([ids[1], ids[0]]);
    expect(first.body.nextBefore).toBe(ids[0]);
    const next = await request(apps[1]).get(path + '?limit=2&before=' + first.body.nextBefore).expect(200);
    expect(next.body.messages.map(row => row.id)).toEqual([ids[3], ids[2]]);
    expect(next.body.nextBefore).toBeNull();
    await request(apps[0]).get(path + '?before=invalid').expect(400);
    await request(apps[0]).get(path + '?limit=0').expect(400);
  });
});
