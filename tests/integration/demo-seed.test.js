import { afterEach, beforeEach, expect, it } from 'vitest';
import { createTestSchema } from './helpers/postgres.js';

const seed = 'database/seeds/demo.js';
const existingCycle = '00000000-0000-4000-8000-000000000037';
const conflictingTeam = '00000000-0000-4000-8000-000000000038';
let database;

beforeEach(async () => {
  database = await createTestSchema();
  const result = await database.runScript('apps/api/src/db/migrate.js');
  expect(result.code, result.output).toBe(0);
});

afterEach(async () => { await database?.close(); });

async function runSeed() {
  const result = await database.runScript(seed);
  expect(result.code, result.output).toBe(0);
}

it('seeds stable squads and a scheduled match when several seeds start together', async () => {
  const results = await Promise.all(Array.from({ length: 6 }, () => database.runScript(seed)));
  for (const result of results) expect(result.code, result.output).toBe(0);
  const { rows: first } = await database.pool.query(`SELECT t.id, t.name, t.short_name,
    array_agg(p.id ORDER BY p.id) AS player_ids FROM teams t JOIN players p ON p.team_id = t.id
    GROUP BY t.id ORDER BY t.short_name`);
  expect(first.map(({ name, short_name, player_ids }) => [name, short_name, player_ids.length])).toEqual([
    ['Chennai Super Kings', 'CSK', 11], ['Royal Challengers Bengaluru', 'RCB', 11],
  ]);
  const match = await database.pool.query('SELECT * FROM matches');
  expect(match.rows).toEqual([expect.objectContaining({
    id: 'demo', home_team_id: first[0].id, away_team_id: first[1].id,
    status: 'scheduled', last_seq: '0', current_cycle_id: null,
  })]);
  await expect(database.pool.query('SELECT id FROM match_cycles')).resolves.toMatchObject({ rows: [] });
  await expect(database.pool.query('SELECT id FROM users')).resolves.toMatchObject({ rows: [] });

  await runSeed();
  const { rows: second } = await database.pool.query(`SELECT t.id, t.name, t.short_name,
    array_agg(p.id ORDER BY p.id) AS player_ids FROM teams t JOIN players p ON p.team_id = t.id
    GROUP BY t.id ORDER BY t.short_name`);
  expect(second).toEqual(first);
  await expect(database.pool.query('SELECT * FROM matches')).resolves.toMatchObject({ rows: match.rows });
});

it('preserves the current cycle, sequence, status, and update time on rerun', async () => {
  await runSeed();
  await database.pool.query(`INSERT INTO match_cycles (id, match_id, cycle_no, status, current_innings, first_seq)
    VALUES ($1, 'demo', 1, 'live', 1, 1)`, [existingCycle]);
  await database.pool.query(`UPDATE matches SET current_cycle_id = $1, last_seq = 37,
    status = 'live', updated_at = '2026-12-23T00:00:00Z' WHERE id = 'demo'`, [existingCycle]);
  const before = await database.pool.query('SELECT * FROM matches');
  const cycles = await database.pool.query('SELECT * FROM match_cycles');

  await runSeed();

  await expect(database.pool.query('SELECT * FROM matches')).resolves.toMatchObject({ rows: before.rows });
  await expect(database.pool.query('SELECT * FROM match_cycles')).resolves.toMatchObject({ rows: cycles.rows });
});

it('rolls back the fixture when the second team name belongs to another ID', async () => {
  await database.pool.query("INSERT INTO teams (id, name, short_name) VALUES ($1, 'Royal Challengers Bengaluru', 'EXS')", [conflictingTeam]);
  const result = await database.runScript(seed);
  expect(result.code, result.output).toBe(1);
  expect(result.output).toContain('teams_name_key');
  await expect(database.pool.query('SELECT id FROM teams')).resolves.toMatchObject({ rows: [{ id: conflictingTeam }] });
  await expect(database.pool.query('SELECT id FROM players')).resolves.toMatchObject({ rows: [] });
  await expect(database.pool.query('SELECT id FROM matches')).resolves.toMatchObject({ rows: [] });
});
