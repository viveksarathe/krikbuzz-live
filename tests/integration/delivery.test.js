import { afterEach, beforeEach, expect, it } from 'vitest';
import { createPool } from '../../apps/api/src/db/pool.js';
import { advanceDelivery } from '../../apps/api/src/modules/match/service.js';
import { createTestSchema } from './helpers/postgres.js';

let database;
let pool;

beforeEach(async () => {
  database = await createTestSchema();
  pool = database.pool;
  for (const path of ['apps/api/src/db/migrate.js', 'database/seeds/demo.js']) {
    const result = await database.runScript(path);
    expect(result.code, result.output).toBe(0);
  }
});

afterEach(async () => { await database?.close(); });

function play(changes = {}, connection = pool) {
  return advanceDelivery(connection, 'demo', ({ innings: { strikerId, nonStrikerId, bowlerId } }) => ({
    batterId: strikerId, nonStrikerId, bowlerId, batRuns: 0, extraRuns: 0, extraType: 'none', ...changes,
  }));
}

const wide = { extraType: 'wide', extraRuns: 1 };

it('stores 4, wide, 1 as 6/0 in 0.2 with an immutable replay and a pending outbox event per delivery', async () => {
  const first = await play({ batRuns: 4, boundary: 4 });
  await play(wide);
  const third = await play({ batRuns: 1 });
  expect(third).toMatchObject({ seq: 3, score: { runs: 6, wickets: 0, legalBalls: 2, overs: '0.2' } });
  const { rows } = await pool.query('SELECT * FROM balls ORDER BY seq');
  expect(rows.map(row => [row.seq, row.delivery_in_over, row.legal_ball_no, row.total_runs])).toEqual([
    ['1', 1, 1, 4], ['2', 2, 1, 1], ['3', 3, 2, 1],
  ]);
  expect(rows[0].event_payload).toEqual(first);
  expect(first).toMatchObject({ type: 'ball', matchId: 'demo', cycleId: rows[0].cycle_id, seq: 1,
    score: { runs: 4, legalBalls: 1 }, boundary: 4, freeHitPending: false });
  expect(rows[2].event_payload).toEqual(third);
  const events = await pool.query("SELECT payload, published_at FROM outbox_events WHERE event_type = 'ball'");
  expect(events.rows).toHaveLength(3);
  for (const ball of rows) {
    expect(events.rows).toContainEqual({ payload: ball.event_payload, published_at: null });
  }
  await expect(pool.query('SELECT * FROM innings WHERE number = 1')).resolves.toMatchObject({ rows: [
    { runs: 6, extras: 1, wickets: 0, legal_balls: 2, first_seq: '1',
      striker_id: rows[0].non_striker_id, non_striker_id: rows[0].batter_id },
  ] });
  await expect(pool.query('SELECT * FROM player_stats WHERE bat_runs > 0')).resolves.toMatchObject({ rows: [
    { player_id: rows[0].batter_id, bat_runs: 5, balls_faced: 2, fours: 1 },
  ] });
  await expect(pool.query('SELECT * FROM player_stats WHERE runs_conceded > 0')).resolves.toMatchObject({ rows: [
    { player_id: rows[0].bowler_id, bowling_legal_balls: 2, runs_conceded: 6 },
  ] });
});

function takeWicket() {
  return advanceDelivery(pool, 'demo', ({ innings: { strikerId, nonStrikerId, bowlerId } }) => ({
    batterId: strikerId, nonStrikerId, bowlerId, batRuns: 0, extraRuns: 0, extraType: 'none',
    wicket: { type: 'bowled', batterId: strikerId },
  }));
}

async function repeat(count, action) {
  for (let i = 0; i < count; i++) await action();
}

it('locks on an opening wide and restores a free hit across a restart and another wide', async () => {
  await play(wide);
  const { rows: [opening] } = await pool.query('SELECT * FROM overs');
  expect(opening).toMatchObject({ status: 'locked', first_seq: '1', legal_balls: 0, locked_at: expect.any(Date) });

  await repeat(5, play);
  const noBall = await play({ extraType: 'no_ball', extraRuns: 1, batRuns: 6, boundary: 6 });
  expect(noBall).toMatchObject({ seq: 7, boundary: 6, freeHitPending: true });
  // A new pool has no existing sessions or in-memory match context.
  const restarted = createPool({ DATABASE_URL: pool.options.connectionString });
  try {
    expect(await play(wide, restarted)).toMatchObject({ seq: 8, freeHitPending: true });
    await expect(takeWicket()).rejects.toThrow('Unsupported wicket');
    expect(await play()).toMatchObject({ seq: 9, freeHitPending: false });
    expect(await takeWicket()).toMatchObject({ seq: 10, isWicket: true });
  } finally {
    await restarted.end();
  }
  const { rows } = await pool.query('SELECT * FROM balls ORDER BY seq');
  expect(rows[6].event_payload).toEqual(noBall);
  expect(rows.slice(6).map(row => [row.over_no, row.delivery_in_over, row.legal_ball_no])).toEqual([
    [1, 7, 5], [1, 8, 5], [1, 9, 6], [2, 1, 1],
  ]);
  expect(rows[9].bowler_id).not.toBe(rows[8].bowler_id);
  expect(rows[9].batter_id).toBe(rows[8].non_striker_id);
  await expect(pool.query('SELECT * FROM overs ORDER BY over_no')).resolves.toMatchObject({ rows: [
    { status: 'completed', runs: 9, legal_balls: 6, final_seq: '9' },
    { status: 'locked', runs: 0, legal_balls: 1, first_seq: '10' },
    { status: 'open', over_no: 3, first_seq: null },
  ] });
  await expect(pool.query('SELECT * FROM player_stats WHERE is_out')).resolves.toMatchObject({ rows: [
    { player_id: rows[9].batter_id },
  ] });
  await expect(pool.query('SELECT * FROM player_stats WHERE wickets > 0')).resolves.toMatchObject({ rows: [
    { player_id: rows[9].bowler_id, wickets: 1, dots: 1 },
  ] });
});

it('restores every projection after a late outbox failure and reuses the uncommitted sequence on retry', async () => {
  await repeat(5, play);
  // A deferred trigger fires at COMMIT, after the over and player projections were written.
  await pool.query(`
    CREATE FUNCTION reject_event() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF EXISTS (SELECT 1 FROM balls WHERE seq = 6 AND bat_runs = 4) THEN
        RAISE EXCEPTION 'test outbox failure after sixth ball';
      END IF;
      RETURN NEW;
    END;
    $$;
    CREATE CONSTRAINT TRIGGER reject_event AFTER INSERT ON outbox_events
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION reject_event()`);
  const snapshot = async () => (await pool.query(`SELECT
    (SELECT jsonb_agg(m) FROM matches m) AS matches,
    (SELECT jsonb_agg(c) FROM match_cycles c) AS cycles,
    (SELECT jsonb_agg(i ORDER BY number) FROM innings i) AS innings,
    (SELECT jsonb_agg(o ORDER BY over_no) FROM overs o) AS overs,
    (SELECT jsonb_agg(s ORDER BY innings, player_id) FROM player_stats s) AS stats,
    (SELECT jsonb_agg(b ORDER BY seq) FROM balls b) AS balls,
    (SELECT jsonb_agg(e ORDER BY id) FROM outbox_events e) AS events`)).rows;
  const before = await snapshot();
  await expect(play({ batRuns: 4, boundary: 4 })).rejects.toThrow('test outbox failure after sixth ball');
  expect(await snapshot()).toEqual(before);
  expect(await play()).toMatchObject({ seq: 6, score: { runs: 0, legalBalls: 6 } });
});

// Observe actual row-lock contention, including PostgreSQL's queue of indirect blockers.
async function countWaiters(holder) {
  await holder.query('SELECT pg_stat_clear_snapshot()');
  const { rows: [row] } = await holder.query(`
    WITH RECURSIVE chain(pid) AS (
      SELECT pg_backend_pid()
      UNION
      SELECT a.pid FROM pg_stat_activity a JOIN chain ON chain.pid = ANY(pg_blocking_pids(a.pid))
    )
    SELECT count(*)::int - 1 AS waiting FROM chain`);
  return row.waiting;
}

it('serializes two blocked writers before strike and sequence allocation', async () => {
  await play();
  const holder = await pool.connect();
  const writes = [];
  try {
    await holder.query('BEGIN');
    await holder.query("SELECT id FROM matches WHERE id = 'demo' FOR UPDATE");
    for (let i = 1; i <= 2; i++) {
      writes.push(play({ batRuns: 1 }).catch(error => error));
      await expect.poll(() => countWaiters(holder), { timeout: 1200, interval: 10 }).toBe(i);
    }
  } finally {
    await holder.query('ROLLBACK');
    holder.release();
  }
  const results = await Promise.all(writes);
  for (const result of results) if (result instanceof Error) throw result;
  const { rows } = await pool.query('SELECT * FROM balls ORDER BY seq');
  expect(rows.map(row => row.seq)).toEqual(['1', '2', '3']);
  expect(rows[2].batter_id).toBe(rows[1].non_striker_id);
  expect(rows[2].non_striker_id).toBe(rows[1].batter_id);
  expect(rows[2].event_payload.score).toMatchObject({ runs: 2, legalBalls: 3 });
});

it('switches sides after ten wickets, ends a chase early and rolls over without rewriting the old cycle', async () => {
  const opening = await takeWicket();
  await repeat(9, takeWicket);
  const { rows: [match] } = await pool.query('SELECT * FROM matches');
  expect(match).toMatchObject({ current_cycle_id: opening.cycleId, status: 'live', last_seq: '10' });
  await expect(pool.query('SELECT * FROM match_cycles')).resolves.toMatchObject({ rows: [
    { status: 'live', target: 1, current_innings: 2, first_seq: '1' },
  ] });
  await expect(pool.query('SELECT * FROM innings ORDER BY number')).resolves.toMatchObject({ rows: [
    { batting_team_id: match.home_team_id, wickets: 10, legal_balls: 10, status: 'completed', final_seq: '10' },
    { batting_team_id: match.away_team_id, runs: 0, wickets: 0, legal_balls: 0, status: 'live' },
  ] });
  const { rows: dismissed } = await pool.query('SELECT dismissed_batter_id FROM balls');
  expect(new Set(dismissed.map(row => row.dismissed_batter_id)).size).toBe(10);
  await expect(pool.query('SELECT * FROM overs ORDER BY innings, over_no')).resolves.toMatchObject({ rows: [
    { status: 'completed', final_seq: '6' },
    { status: 'cancelled', final_seq: '10', legal_balls: 4 },
    { status: 'cancelled', innings: 1, over_no: 3, first_seq: null },
    { status: 'open', innings: 2, over_no: 1 },
  ] });

  const winning = await play(wide);
  expect(winning).toMatchObject({ cycleId: opening.cycleId, seq: 11, innings: 2, inningsCompleted: true,
    score: { runs: 1, wickets: 0, legalBalls: 0, target: 1 } });
  await expect(pool.query('SELECT * FROM matches')).resolves.toMatchObject({ rows: [
    { status: 'finished', last_seq: '11' },
  ] });
  const next = await play();
  expect(next).toMatchObject({ seq: 12, innings: 1, score: { runs: 0, wickets: 0, legalBalls: 1, target: null } });
  expect(next.cycleId).not.toBe(opening.cycleId);
  await expect(pool.query('SELECT * FROM match_cycles ORDER BY cycle_no')).resolves.toMatchObject({ rows: [
    { id: opening.cycleId, status: 'completed', winner_team_id: match.away_team_id, first_seq: '1', last_seq: '11',
      ended_at: expect.any(Date) },
    { id: next.cycleId, status: 'live', first_seq: '12', cycle_no: 2 },
  ] });
  await expect(pool.query('SELECT * FROM matches')).resolves.toMatchObject({ rows: [
    { status: 'live', last_seq: '12', current_cycle_id: next.cycleId },
  ] });
  await expect(pool.query('SELECT event_payload FROM balls WHERE seq = 11'))
    .resolves.toMatchObject({ rows: [{ event_payload: winning }] });
});

it.each([
  ['tie', 2],
  ['defense', 1],
])('resolves a %s when the chasing side loses its final wicket', async (_result, runs) => {
  await play({ batRuns: 2 });
  await repeat(10, takeWicket);
  await play({ batRuns: runs });
  await repeat(10, takeWicket);
  const { rows: [match] } = await pool.query('SELECT * FROM matches');
  expect(match).toMatchObject({ status: 'finished', last_seq: '22' });
  await expect(pool.query('SELECT * FROM match_cycles')).resolves.toMatchObject({ rows: [
    { status: 'completed', target: 3, last_seq: '22', winner_team_id: runs === 2 ? null : match.home_team_id },
  ] });
  await expect(pool.query('SELECT * FROM innings ORDER BY number')).resolves.toMatchObject({ rows: [
    { status: 'completed', runs: 2, wickets: 10, first_seq: '1', final_seq: '11' },
    { status: 'completed', runs, wickets: 10, first_seq: '12', final_seq: '22' },
  ] });
});

it('caps an innings at 120 legal deliveries and rotates eligible bowlers within four overs each', async () => {
  await play(wide);
  await repeat(120, play);
  const { rows: overs } = await pool.query(`
    SELECT o.*, b.bowler_id, p.role, p.team_id, i.bowling_team_id
    FROM overs o JOIN balls b ON b.seq = o.first_seq AND b.cycle_id = o.cycle_id
    JOIN players p ON p.id = b.bowler_id
    JOIN innings i ON i.cycle_id = o.cycle_id AND i.number = o.innings
    WHERE o.innings = 1 ORDER BY o.over_no`);
  expect(overs).toHaveLength(20);
  const counts = new Map();
  for (const [index, over] of overs.entries()) {
    expect(over).toMatchObject({ over_no: index + 1, status: 'completed', legal_balls: 6,
      team_id: over.bowling_team_id, final_seq: String((index + 1) * 6 + 1) });
    expect(['bowler', 'all_rounder']).toContain(over.role);
    expect(over.bowler_id).not.toBe(overs[index - 1]?.bowler_id);
    counts.set(over.bowler_id, (counts.get(over.bowler_id) ?? 0) + 1);
  }
  expect(Math.max(...counts.values())).toBeLessThanOrEqual(4);
  expect(overs.some(over => over.role === 'all_rounder')).toBe(true);
  await expect(pool.query('SELECT * FROM innings ORDER BY number')).resolves.toMatchObject({ rows: [
    { status: 'completed', legal_balls: 120, runs: 1, wickets: 0, first_seq: '1', final_seq: '121' },
    { status: 'live', legal_balls: 0 },
  ] });
  expect(await play()).toMatchObject({ seq: 122, innings: 2, score: { runs: 0, target: 2 } });
}, 30000);
