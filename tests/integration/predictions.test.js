import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app.js';
import { issueToken } from '../../apps/api/src/modules/auth/tokens.js';
import { advanceDelivery, initializeMatch } from '../../apps/api/src/modules/match/service.js';
import { createTestSchema } from './helpers/postgres.js';

const authConfig = { secret: randomBytes(32), ttl: '1h' };
const match = '/api/matches/demo';
const guess = { innings: 1, over: 1, bucket: '0-5' };
let database;
let app;
let cycleId;

beforeEach(async () => {
  database = await createTestSchema();
  for (const path of ['apps/api/src/db/migrate.js', 'database/seeds/demo.js']) {
    const result = await database.runScript(path);
    expect(result.code, result.output).toBe(0);
  }
  app = createApp({ pool: database.pool, authConfig });
  ({ cycleId } = await initializeMatch(database.pool, 'demo'));
});

afterEach(async () => { await database?.close(); });

async function user(name, role = 'fan') {
  const userId = randomUUID();
  await database.pool.query(`INSERT INTO users (id, email, name, password_hash, role)
    VALUES ($1, $2, $3, 'fixture-only', $4)`, [userId, `${userId}@example.test`, name, role]);
  return { userId, name, token: issueToken(userId, authConfig) };
}

function predict(fan, changes = {}) {
  return request(app).post(`${match}/predictions`).set('Authorization', `Bearer ${fan.token}`)
    .send({ ...guess, ...changes });
}

async function myPredictions(fan) {
  const response = await request(app).get(`${match}/predictions/me`)
    .set('Authorization', `Bearer ${fan.token}`).expect(200);
  return response.body;
}

it('accepts one fan prediction on the initialized opening over and refuses edits', async () => {
  const fan = await user('Ari');
  const response = await predict(fan, { cycleId }).expect(201);
  expect(await myPredictions(fan)).toMatchObject({
    cycleId, predictions: [{ ...guess, status: 'pending', actualRuns: null }],
  });
  const other = await user('Other');
  await request(app).get(match + '/predictions/me').set('Authorization', 'Bearer ' + other.token)
    .expect(200, { cycleId, predictions: [] });
  expect(response.body).toMatchObject({ ...guess, cycleId, status: 'pending' });
  await predict(fan, { bucket: '11+' }).expect(409);
  await expect(database.pool.query('SELECT * FROM predictions')).resolves.toMatchObject({ rows: [
    { user_id: fan.userId, cycle_id: cycleId, innings: 1, over_no: 1, bucket: '0-5', points: null },
  ] });
});

function play(changes = {}, wicket = false) {
  return advanceDelivery(database.pool, 'demo', ({ innings: { strikerId, nonStrikerId, bowlerId } }) => ({
    batterId: strikerId, nonStrikerId, bowlerId, batRuns: 0, extraRuns: 0, extraType: 'none',
    ...(wicket ? { wicket: { type: 'bowled', batterId: strikerId } } : {}), ...changes,
  }));
}

async function leaderboard() {
  const response = await request(app).get(`${match}/leaderboard`).expect(200);
  return response.body;
}

it('rejects unauthorized or malformed requests and unavailable windows before writing', async () => {
  const fan = await user('Fan');
  await request(app).post(`${match}/predictions`).send(guess).expect(401);
  await predict(await user('Admin', 'admin')).expect(403);
  for (const changes of [{ innings: 3 }, { over: 0 }, { over: 21 }, { over: 1.5 },
    { bucket: '6-11' }, { cycleId: 'bad' }, { points: 10 }]) {
    await predict(fan, changes).expect(400);
  }
  await predict(fan, { over: 2 }).expect(409);
  await predict(fan, { innings: 2 }).expect(409);
  await predict(fan, { cycleId: randomUUID() }).expect(409);
  expect((await database.pool.query('SELECT id FROM predictions')).rows).toEqual([]);
});

it('accepts exactly one concurrent guess from the same fan', async () => {
  const fan = await user('Fan');
  const results = await Promise.all([predict(fan), predict(fan, { bucket: '6-10' })]);
  expect(results.map(response => response.status).sort()).toEqual([201, 409]);
  const accepted = results.find(response => response.status === 201);
  expect((await database.pool.query('SELECT bucket FROM predictions')).rows)
    .toEqual([{ bucket: accepted.body.bucket }]);
});

it('serializes a guess against a wide and opens only the next over', async () => {
  const fan = await user('Fan');
  const holder = await database.pool.connect();
  let pending;
  let results;
  try {
    await holder.query('BEGIN');
    await holder.query("SELECT id FROM matches WHERE id = 'demo' FOR UPDATE");
    pending = Promise.allSettled([predict(fan), play({ extraType: 'wide', extraRuns: 1 })]);
    await expect.poll(async () => {
      await holder.query('SELECT pg_stat_clear_snapshot()');
      const { rows } = await holder.query(`
        WITH RECURSIVE chain(pid) AS (
          SELECT pg_backend_pid()
          UNION
          SELECT a.pid FROM pg_stat_activity a JOIN chain ON chain.pid = ANY(pg_blocking_pids(a.pid))
        )
        SELECT count(*)::int - 1 AS waiting FROM chain`);
      return rows[0].waiting;
    }, { timeout: 1200, interval: 10 }).toBe(2);
  } finally {
    await holder.query('ROLLBACK');
    holder.release();
    results = await pending;
  }
  const [submission, ball] = results.map(result => {
    if (result.status === 'rejected') throw result.reason;
    return result.value;
  });
  expect([201, 409]).toContain(submission.status);
  expect(ball).toMatchObject({ isLegal: false, seq: 1 });
  const { rows } = await database.pool.query('SELECT status FROM predictions');
  expect(rows).toEqual(submission.status === 201 ? [{ status: 'pending' }] : []);
  await predict(fan).expect(409);
  const snapshot = await request(app).get(match).expect(200);
  expect(snapshot.body.predictionOver).toBe(2);
  await predict(fan, { over: 2 }).expect(201);
  await predict(fan, { over: 3 }).expect(409);
});

it('settles all nine scoring combinations at 5, 6, 10 and 11 runs and ranks ties without private data', async () => {
  const buckets = ['0-5', '6-10', '11+'];
  const fans = await Promise.all(['Ari', 'Dev', 'Neel'].map(name => user(name)));
  const totals = [5, 6, 10, 11];
  const awards = [[10, 3, 0], [3, 10, 3], [3, 10, 3], [0, 3, 10]];
  for (const [index, runs] of totals.entries()) {
    const over = index + 1;
    for (const [fanIndex, fan] of fans.entries()) {
      await predict(fan, { over, bucket: buckets[fanIndex] }).expect(201);
    }
    await play({ extraType: 'wide', extraRuns: 1 });
    await play({ batRuns: 4, boundary: 4 });
    await play({ batRuns: runs - 5 });
    for (let i = 0; i < 4; i++) await play();
    const { rows } = await database.pool.query('SELECT * FROM predictions WHERE over_no = $1', [over]);
    expect(rows).toHaveLength(3);
    for (const [fanIndex, fan] of fans.entries()) {
      expect(rows.find(row => row.user_id === fan.userId)).toMatchObject({
        points: awards[index][fanIndex], status: 'scored', scored_at: expect.any(Date),
      });
    }
    await predict(fans[0], { over }).expect(409);
  }
  expect((await myPredictions(fans[0])).predictions.map(row => row.actualRuns)).toEqual(totals);
  const result = await leaderboard();
  expect(result.cycleId).toBe(cycleId);
  expect(result.leaderboard).toHaveLength(3);
  for (const [index, fan] of fans.entries()) {
    expect(result.leaderboard).toContainEqual({
      userId: fan.userId, name: fan.name, points: index === 1 ? 26 : 16, rank: index === 1 ? 1 : 2,
      predictionCount: 4,
    });
  }
  expect(result.leaderboard.map(row => row.rank)).toEqual([1, 2, 2]);
  expect(await leaderboard()).toEqual(result);
  const { rows } = await database.pool.query("SELECT payload FROM outbox_events WHERE event_type = 'leaderboard'");
  expect(rows).toHaveLength(4);
  expect(rows).toContainEqual({ payload: { matchId: 'demo', asOfSeq: 28, ...result } });
});

it('cancels the partial and unplayed overs, then isolates scores and stale submissions across cycles', async () => {
  const fan = await user('Fan');
  await predict(fan).expect(201);
  await play({}, true);
  await predict(fan, { over: 2 }).expect(201);
  for (let i = 0; i < 5; i++) await play({}, true);
  await play({ extraType: 'wide', extraRuns: 1 });
  expect((await myPredictions(fan)).predictions[1]).toMatchObject({ status: 'pending', actualRuns: null });
  await play({}, true);
  await predict(fan, { over: 3 }).expect(201);
  for (let i = 0; i < 3; i++) await play({}, true);
  await predict(fan, { innings: 2 }).expect(201);
  await play({ batRuns: 2 });
  expect((await myPredictions(fan)).predictions.map(row => row.actualRuns)).toEqual([0, null, null, null]);
  const { rows } = await database.pool.query('SELECT status, points FROM predictions ORDER BY innings, over_no');
  expect(rows).toEqual([
    { status: 'scored', points: 10 }, { status: 'cancelled', points: null },
    { status: 'cancelled', points: null }, { status: 'cancelled', points: null },
  ]);
  expect(await leaderboard()).toMatchObject({
    cycleId, leaderboard: [{ userId: fan.userId, points: 10, predictionCount: 1 }],
  });
  const next = await initializeMatch(database.pool, 'demo');
  expect(next.cycleId).not.toBe(cycleId);
  await predict(fan, { cycleId }).expect(409);
  await predict(fan, { cycleId: next.cycleId }).expect(201);
  expect(await leaderboard()).toEqual({ cycleId: next.cycleId, leaderboard: [] });
});

it('rolls back settlement when writing the leaderboard fails, then scores once on retry', async () => {
  const fan = await user('Fan');
  await predict(fan).expect(201);
  for (let i = 0; i < 5; i++) await play();
  await database.pool.query(`ALTER TABLE outbox_events ADD CONSTRAINT reject_leaderboard
    CHECK (event_type <> 'leaderboard')`);
  await expect(play()).rejects.toMatchObject({ constraint: 'reject_leaderboard' });
  expect(await leaderboard()).toEqual({ cycleId, leaderboard: [] });
  await expect(database.pool.query('SELECT status, points, scored_at FROM predictions'))
    .resolves.toMatchObject({ rows: [{ status: 'pending', points: null, scored_at: null }] });
  await database.pool.query('ALTER TABLE outbox_events DROP CONSTRAINT reject_leaderboard');
  expect(await play()).toMatchObject({ seq: 6, overCompleted: true });
  await play();
  const result = await leaderboard();
  expect(result.leaderboard).toMatchObject([{ userId: fan.userId, points: 10, predictionCount: 1 }]);
  const { rows } = await database.pool.query("SELECT payload FROM outbox_events WHERE event_type = 'leaderboard'");
  expect(rows).toEqual([{ payload: { matchId: 'demo', asOfSeq: 6, ...result } }]);
});

it('opens the next window when resuming an over started before prediction previews existed', async () => {
  // Model an older writer that created no preview when the first ball landed.
  await database.pool.query(`
    CREATE FUNCTION skip_preview() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.over_no = 2 AND EXISTS (SELECT 1 FROM overs WHERE over_no = 1 AND status = 'locked') THEN
        RETURN NULL;
      END IF;
      RETURN NEW;
    END;
    $$;
    CREATE TRIGGER skip_preview BEFORE INSERT ON overs FOR EACH ROW EXECUTE FUNCTION skip_preview()`);
  await play();
  expect((await database.pool.query('SELECT over_no FROM overs')).rows).toEqual([{ over_no: 1 }]);
  for (let i = 0; i < 5; i++) await play();
  await predict(await user('Fan'), { over: 2 }).expect(201);
  expect(await play()).toMatchObject({ over: 2, seq: 7, deliveryInOver: 1 });
});
