import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app.js';
import { issueToken } from '../../apps/api/src/modules/auth/tokens.js';
import { advanceDelivery } from '../../apps/api/src/modules/match/service.js';
import { createTestSchema } from './helpers/postgres.js';

const authConfig = { secret: randomBytes(32), ttl: '1h' };
const match = '/api/matches/demo';
let database;
let app;

beforeEach(async () => {
  database = await createTestSchema();
  for (const path of ['apps/api/src/db/migrate.js', 'database/seeds/demo.js']) {
    const result = await database.runScript(path);
    expect(result.code, result.output).toBe(0);
  }
  app = createApp({ pool: database.pool, authConfig });
});

afterEach(async () => { await database?.close(); });

it('lets guests discover a scheduled match and read empty history without starting it', async () => {
  const list = await request(app).get('/api/matches').expect(200);
  expect(list.body.matches).toMatchObject([
    { id: 'demo', status: 'scheduled', teams: expect.anything(), cycleId: null, lastSeq: 0, score: null },
  ]);
  const snapshot = await request(app).get(match).expect(200);
  expect(snapshot.body).toMatchObject(list.body.matches[0]);
  await request(app).get(`${match}/balls`).expect(200, { balls: [] });
  await expect(database.pool.query('SELECT id FROM match_cycles')).resolves.toMatchObject({ rows: [] });
});

async function bearer(role) {
  const id = randomUUID();
  await database.pool.query(`INSERT INTO users (id, email, name, password_hash, role)
    VALUES ($1, $2, 'Test User', 'fixture-only', $3)`, [id, `${role}@example.test`, role]);
  return `Bearer ${issueToken(id, authConfig)}`;
}

function simulate(admin, body = {}) {
  return request(app).post(`${match}/simulate`).set('Authorization', admin).send(body);
}

it('returns 404 for an unknown match on snapshot, replay and authorized simulation', async () => {
  const missing = '/api/matches/missing';
  await request(app).get(missing).expect(404);
  await request(app).get(`${missing}/balls?since=0`).expect(404);
  await request(app).post(`${missing}/simulate`).set('Authorization', await bearer('admin')).send({}).expect(404);
});

it('refuses invalid, ambiguous and unsafe replay cursors', async () => {
  for (const query of ['since=', 'since=-1', 'since=1.5', 'since=1e2', 'since=0x10', 'since=NaN',
    'since=%201', 'since=9007199254740992', 'since=0&since=1']) {
    await request(app).get(`${match}/balls?${query}`).expect(400);
  }
});

it('restricts simulation to admins and refuses supplied delivery outcomes without writing a ball', async () => {
  await request(app).post(`${match}/simulate`).send({}).expect(401);
  await simulate(await bearer('fan')).expect(403);
  await simulate(await bearer('admin'), { batRuns: 6, seq: 42 }).expect(400);
  await expect(database.pool.query('SELECT last_seq FROM matches')).resolves.toMatchObject({ rows: [{ last_seq: '0' }] });
  await expect(database.pool.query('SELECT seq FROM balls')).resolves.toMatchObject({ rows: [] });
  await expect(database.pool.query('SELECT id FROM outbox_events')).resolves.toMatchObject({ rows: [] });
});

function play(changes) {
  return advanceDelivery(database.pool, 'demo', ({ innings: { strikerId, nonStrikerId, bowlerId } }) => ({
    batterId: strikerId, nonStrikerId, bowlerId, batRuns: 0, extraRuns: 0, extraType: 'none', ...changes,
  }));
}

it('replays committed payloads in exclusive sequence order and returns the matching guest score', async () => {
  const first = await play({ batRuns: 4, boundary: 4 });
  const wide = await play({ extraType: 'wide', extraRuns: 1 });
  const single = await play({ batRuns: 1 });
  await request(app).get(`${match}/balls`).expect(200, { balls: [first, wide, single] });
  await request(app).get(`${match}/balls?since=1`).expect(200, { balls: [wide, single] });
  await request(app).get(`${match}/balls?since=3`).expect(200, { balls: [] });
  const summary = { id: 'demo', status: 'live', cycleId: first.cycleId, lastSeq: 3,
    score: { runs: 6, wickets: 0, legalBalls: 2, overs: '0.2', target: null } };
  const snapshot = await request(app).get(match).expect(200);
  expect(snapshot.body).toMatchObject(summary);
  const list = await request(app).get('/api/matches').expect(200);
  expect(list.body.matches).toMatchObject([summary]);
});

it('serves the active chase score even when the latest immutable event closed the first innings', async () => {
  for (let i = 0; i < 10; i++) {
    await advanceDelivery(database.pool, 'demo', ({ innings: { strikerId, nonStrikerId, bowlerId } }) => ({
      batterId: strikerId, nonStrikerId, bowlerId, batRuns: 0, extraRuns: 0, extraType: 'none',
      wicket: { type: 'bowled', batterId: strikerId },
    }));
  }
  const snapshot = await request(app).get(match).expect(200);
  expect(snapshot.body).toMatchObject({ status: 'live', lastSeq: 10,
    score: { runs: 0, wickets: 0, legalBalls: 0, target: 1 } });
  const replay = await request(app).get(`${match}/balls?since=9`).expect(200);
  expect(replay.body.balls).toMatchObject([{ seq: 10, innings: 1, score: { wickets: 10, legalBalls: 10 } }]);
});

it('commits each racing admin and simulator delivery exactly once and serves a coherent snapshot', async () => {
  const admin = await bearer('admin');
  await play({ batRuns: 1 });
  const [manual, timer, snapshot] = await Promise.all([
    simulate(admin).expect(200),
    play({ batRuns: 2 }),
    request(app).get(match).expect(200),
  ]);
  expect(manual.body).toMatchObject({ type: 'ball', matchId: 'demo', cycleId: timer.cycleId });
  expect([manual.body.seq, timer.seq].sort()).toEqual([2, 3]);
  const { rows } = await database.pool.query("SELECT event_payload FROM balls WHERE match_id = 'demo' ORDER BY seq");
  const saved = rows.map(row => row.event_payload);
  expect(saved).toHaveLength(3);
  expect(saved[manual.body.seq - 1]).toEqual(manual.body);
  expect(saved[timer.seq - 1]).toEqual(timer);
  expect(snapshot.body.lastSeq).toBeGreaterThanOrEqual(1);
  expect(snapshot.body.score).toMatchObject(saved[snapshot.body.lastSeq - 1].score);
  await request(app).get(`${match}/balls?since=1`).expect(200, { balls: saved.slice(1) });
  const final = await request(app).get(match).expect(200);
  expect(final.body).toMatchObject({ lastSeq: 3, score: saved[2].score });
  await expect(database.pool.query("SELECT payload FROM outbox_events WHERE event_type = 'ball'"))
    .resolves.toMatchObject({ rows: expect.arrayContaining([{ payload: manual.body }, { payload: timer }]) });
});

it('streams the complete history across database pages and cycle boundaries', async () => {
  const committed = [];
  for (let count = 0; count < 251; count++) committed.push(await play({}));
  expect(committed.at(-1).cycleId).not.toBe(committed[0].cycleId);
  const history = await request(app).get(match + '/balls?since=0').expect(200);
  expect(history.body.balls).toEqual(committed);
}, 30000);

it('serves the current scorecard and bounds older feed pages by an inclusive cursor', async () => {
  const first = await play({ batRuns: 4, boundary: 4 });
  const wide = await play({ extraType: 'wide', extraRuns: 1 });
  await play({ batRuns: 1 });
  await request(app).get(match + '/balls?since=1&until=2').expect(200, { balls: [wide] });
  await request(app).get(match + '/balls?until=-1').expect(400);
  await request(app).get('/api/matches/missing/scorecard').expect(404);
  const { body } = await request(app).get(match + '/scorecard').expect(200);
  expect(body.cycleId).toBe(first.cycleId);
  expect(body.innings[0].players).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: first.batterId, name: 'Ari Vale', batRuns: 5, ballsFaced: 2, fours: 1 }),
    expect.objectContaining({ id: first.bowlerId, runsConceded: 6, bowlingLegalBalls: 2 }),
  ]));
});
