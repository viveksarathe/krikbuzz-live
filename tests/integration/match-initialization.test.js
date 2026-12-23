import { afterEach, beforeEach, expect, it } from 'vitest';
import { initializeMatch } from '../../apps/api/src/modules/match/service.js';
import { createTestSchema } from './helpers/postgres.js';

let database;

beforeEach(async () => {
  database = await createTestSchema();
  for (const path of ['apps/api/src/db/migrate.js', 'database/seeds/demo.js']) {
    const result = await database.runScript(path);
    expect(result.code, result.output).toBe(0);
  }
});

afterEach(async () => { await database?.close(); });

it('initializes the seeded demo with two innings, opening players, stats, and one open over', async () => {
  const { pool } = database;
  const result = await initializeMatch(pool, 'demo');
  const { rows: [match] } = await pool.query("SELECT * FROM matches WHERE id = 'demo'");
  expect(result).toEqual({ matchId: 'demo', cycleId: match.current_cycle_id, cycleNo: 1, lastSeq: '0', created: true });
  expect(match).toMatchObject({ status: 'live', last_seq: '0' });
  const { rows: [cycle] } = await pool.query('SELECT * FROM match_cycles WHERE id = $1', [result.cycleId]);
  expect(cycle).toMatchObject({ status: 'live', current_innings: 1, first_seq: '1', started_at: expect.any(Date) });

  const { rows: innings } = await pool.query(`SELECT i.*, s.name AS striker, n.name AS non_striker, b.name AS bowler
    FROM innings i LEFT JOIN players s ON s.id = i.striker_id LEFT JOIN players n ON n.id = i.non_striker_id
    LEFT JOIN players b ON b.id = i.bowler_id WHERE i.cycle_id = $1 ORDER BY i.number`, [result.cycleId]);
  expect(innings).toEqual([
    expect.objectContaining({ number: 1, status: 'live', batting_team_id: match.home_team_id, bowling_team_id: match.away_team_id,
      striker: 'Ari Vale', non_striker: 'Dev Rowan', bowler: 'Om Stone', next_batter_index: 2,
      runs: 0, wickets: 0, legal_balls: 0, extras: 0, first_seq: null }),
    expect.objectContaining({ number: 2, status: 'scheduled', batting_team_id: match.away_team_id, bowling_team_id: match.home_team_id,
      striker_id: null, non_striker_id: null, bowler_id: null, next_batter_index: 0 }),
  ]);

  const stats = await pool.query('SELECT * FROM player_stats WHERE cycle_id = $1 ORDER BY innings, player_id', [result.cycleId]);
  const players = await pool.query('SELECT id FROM players ORDER BY id');
  for (const inningsNumber of [1, 2]) {
    expect(stats.rows.filter(row => row.innings === inningsNumber)).toEqual(players.rows.map(({ id }) => ({
      cycle_id: result.cycleId, innings: inningsNumber, player_id: id, bat_runs: 0, balls_faced: 0,
      fours: 0, sixes: 0, wickets: 0, bowling_legal_balls: 0, runs_conceded: 0, dots: 0, is_out: false,
    })));
  }
  await expect(pool.query('SELECT * FROM overs')).resolves.toMatchObject({ rows: [
    { cycle_id: result.cycleId, innings: 1, over_no: 1, status: 'open', runs: 0, legal_balls: 0,
      opens_at: expect.any(Date), locked_at: null, first_seq: null },
  ] });
  await expect(pool.query('SELECT seq FROM balls')).resolves.toMatchObject({ rows: [] });
  await expect(pool.query('SELECT id FROM outbox_events')).resolves.toMatchObject({ rows: [] });
});

it('does not reset a match or any initialized state when called again after play advances', async () => {
  const { pool } = database;
  const first = await initializeMatch(pool, 'demo');
  await pool.query("UPDATE matches SET last_seq = 9, updated_at = '2026-01-01Z' WHERE id = 'demo'");
  await pool.query('UPDATE innings SET runs = 5, legal_balls = 1 WHERE cycle_id = $1 AND number = 1', [first.cycleId]);
  await pool.query("UPDATE overs SET runs = 5, legal_balls = 1, status = 'locked' WHERE cycle_id = $1", [first.cycleId]);
  await pool.query(`UPDATE player_stats SET bat_runs = 5 WHERE innings = 1
    AND player_id = (SELECT striker_id FROM innings WHERE cycle_id = $1 AND number = 1)`, [first.cycleId]);
  const before = (await pool.query('SELECT * FROM matches')).rows;

  await expect(initializeMatch(pool, 'demo')).resolves.toEqual({ ...first, lastSeq: '9', created: false });
  await expect(pool.query('SELECT * FROM matches')).resolves.toMatchObject({ rows: before });
  await expect(pool.query('SELECT id FROM match_cycles')).resolves.toMatchObject({ rows: [{ id: first.cycleId }] });
  await expect(pool.query('SELECT runs FROM innings WHERE number = 1')).resolves.toMatchObject({ rows: [{ runs: 5 }] });
  await expect(pool.query('SELECT runs, status FROM overs')).resolves.toMatchObject({ rows: [{ runs: 5, status: 'locked' }] });
  await expect(pool.query('SELECT bat_runs FROM player_stats WHERE bat_runs > 0')).resolves.toMatchObject({ rows: [{ bat_runs: 5 }] });
});

it('creates only one cycle across concurrent calls on separate database connections', async () => {
  const { pool } = database;
  const promises = Array.from({ length: 5 }, () => initializeMatch(pool, 'demo'));
  const results = await Promise.allSettled(promises);
  expect(results.map(result => result.status)).toEqual(Array(5).fill('fulfilled'));
  const states = results.map(result => result.value);
  expect(states.filter(state => state.created)).toHaveLength(1);
  const cycleId = states[0].cycleId;
  expect(new Set(states.map(state => state.cycleId))).toEqual(new Set([cycleId]));
  await expect(pool.query('SELECT id FROM match_cycles')).resolves.toMatchObject({ rows: [{ id: cycleId }] });
});

it('preserves match sequence precisely when a completed cycle gets a successor', async () => {
  const { pool } = database;
  const first = await initializeMatch(pool, 'demo');
  const lastSeq = '9007199254740993';
  await pool.query("UPDATE match_cycles SET status = 'completed', last_seq = $2 WHERE id = $1", [first.cycleId, lastSeq]);
  await pool.query("UPDATE matches SET status = 'finished', last_seq = $1 WHERE id = 'demo'", [lastSeq]);

  const next = await initializeMatch(pool, 'demo');
  expect(next).toMatchObject({ cycleNo: 2, lastSeq, created: true });
  expect(next.cycleId).not.toBe(first.cycleId);
  await expect(pool.query('SELECT status, first_seq, last_seq FROM match_cycles ORDER BY cycle_no')).resolves.toMatchObject({ rows: [
    { status: 'completed', first_seq: '1', last_seq: lastSeq }, { status: 'live', first_seq: '9007199254740994', last_seq: null },
  ] });
  await expect(pool.query("SELECT last_seq, current_cycle_id FROM matches WHERE id = 'demo'"))
    .resolves.toMatchObject({ rows: [{ last_seq: lastSeq, current_cycle_id: next.cycleId }] });
});

it('rolls back all writes if updating the match pointer fails and can retry', async () => {
  const { pool } = database;
  await pool.query(`CREATE FUNCTION reject_match_update() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'test rejected match update'; END;
    $$;
    CREATE TRIGGER reject_match_update BEFORE UPDATE ON matches FOR EACH ROW EXECUTE FUNCTION reject_match_update()`);
  await expect(initializeMatch(pool, 'demo')).rejects.toThrow('test rejected match update');
  await expect(pool.query(`SELECT (SELECT count(*) FROM match_cycles)::int AS cycles,
    (SELECT count(*) FROM innings)::int AS innings, (SELECT count(*) FROM player_stats)::int AS stats,
    (SELECT count(*) FROM overs)::int AS overs`)).resolves.toMatchObject({ rows: [{ cycles: 0, innings: 0, stats: 0, overs: 0 }] });
  await expect(pool.query("SELECT status, last_seq, current_cycle_id FROM matches WHERE id = 'demo'"))
    .resolves.toMatchObject({ rows: [{ status: 'scheduled', last_seq: '0', current_cycle_id: null }] });

  await pool.query('DROP TRIGGER reject_match_update ON matches');
  await expect(initializeMatch(pool, 'demo')).resolves.toMatchObject({ cycleNo: 1, created: true });
});

it('returns null for an unknown match and declines to initialize an incomplete squad', async () => {
  const { pool } = database;
  await expect(initializeMatch(pool, 'unknown')).resolves.toBeNull();
  await pool.query("DELETE FROM players WHERE name = 'Ari Vale'");
  await expect(initializeMatch(pool, 'demo')).rejects.toThrow('exactly 11 players');
  await expect(pool.query('SELECT id FROM match_cycles')).resolves.toMatchObject({ rows: [] });
});
