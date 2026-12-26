import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestSchema, repoRoot } from './helpers/postgres.js';

const migrate = 'apps/api/src/db/migrate.js';
const ids = {
  user: '00000000-0000-4000-8000-000000000001',
  user2: '00000000-0000-4000-8000-000000000002',
  home: '00000000-0000-4000-8000-000000000003',
  away: '00000000-0000-4000-8000-000000000004',
  cycle: '00000000-0000-4000-8000-000000000005',
  otherCycle: '00000000-0000-4000-8000-000000000006',
  striker: '00000000-0000-4000-8000-000000000007',
  partner: '00000000-0000-4000-8000-000000000008',
  bowler: '00000000-0000-4000-8000-000000000009',
  prediction: '00000000-0000-4000-8000-000000000010',
  prediction2: '00000000-0000-4000-8000-000000000011',
};

let database;
beforeEach(async () => { database = await createTestSchema(); });
afterEach(async () => { await database?.close(); });

async function applyMigration() {
  const result = await database.runScript(migrate);
  expect(result.code, result.output).toBe(0);
}

describe('migration runner', () => {
  it('applies the full initial schema once even when two commands start together', async () => {
    const results = await Promise.all([database.runScript(migrate), database.runScript(migrate)]);
    for (const result of results) expect(result.code, result.output).toBe(0);
    await applyMigration();
    const { rows } = await database.pool.query('SELECT filename FROM schema_migrations ORDER BY filename');
    expect(rows).toEqual([{ filename: '0001_initial_schema.sql' }, { filename: '0002_commentary_attempts.sql' },
      { filename: '0003_push_subscriptions.sql' }, { filename: '0004_sarvam_budget.sql' }]);
    const tables = await database.pool.query('SELECT tablename FROM pg_tables WHERE schemaname = current_schema()');
    expect(tables.rows.map(row => row.tablename).sort()).toEqual([
      'ball_commentary', 'balls', 'chat_messages', 'commentary_attempts', 'innings', 'innings_summaries', 'match_cycles',
      'matches', 'outbox_events', 'overs', 'player_stats', 'players', 'predictions', 'push_subscriptions',
      'sarvam_budget', 'schema_migrations', 'teams', 'users',
    ]);
  }, 12000);

  it('rolls back the DDL and ledger entry of a failed migration', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'krikbuzz-migration-'));
    try {
      await mkdir(join(fixture, 'apps/api/src/db'), { recursive: true });
      await mkdir(join(fixture, 'database/migrations'), { recursive: true });
      await writeFile(join(fixture, 'package.json'), '{"type":"module"}');
      await copyFile(join(repoRoot, migrate), join(fixture, migrate));
      for (const path of ['apps/api/src/config.js', 'apps/api/src/db/pool.js']) {
        await symlink(join(repoRoot, path), join(fixture, path));
      }
      await writeFile(join(fixture, 'database/migrations/0001_fail.sql'),
        'CREATE TABLE rollback_probe (id integer); SELECT 1 / 0;');

      const result = await database.runScript(migrate, fixture);
      expect(result.code, result.output).toBe(1);
      expect(result.output).toContain('division by zero');
      await expect(database.pool.query('SELECT * FROM rollback_probe')).rejects.toMatchObject({ code: '42P01' });
      await expect(database.pool.query('SELECT filename FROM schema_migrations')).resolves.toMatchObject({ rows: [] });
    } finally {
      await rm(fixture, { recursive: true, force: true });
    }
  });
});

async function insertUser(id, email, role = 'fan') {
  return database.pool.query(
    'INSERT INTO users (id, email, name, password_hash, role) VALUES ($1, $2, $3, $4, $5)',
    [id, email, 'Example Fan', 'test-fixture-hash', role],
  );
}

async function insertMatchFixture() {
  const { pool } = database;
  await pool.query("INSERT INTO teams (id, name, short_name) VALUES ($1, 'Home', 'HOM'), ($2, 'Away', 'AWY')", [ids.home, ids.away]);
  await pool.query(`INSERT INTO players (id, team_id, name, role) VALUES
    ($1, $4, 'Striker', 'batter'), ($2, $4, 'Partner', 'batter'), ($3, $5, 'Bowler', 'bowler')`,
  [ids.striker, ids.partner, ids.bowler, ids.home, ids.away]);
  await pool.query(`INSERT INTO matches (id, home_team_id, away_team_id, status) VALUES
    ('demo', $1, $2, 'scheduled'), ('other', $1, $2, 'scheduled')`, [ids.home, ids.away]);
  await pool.query(`INSERT INTO match_cycles (id, match_id, cycle_no, status, current_innings, first_seq) VALUES
    ($1, 'demo', 1, 'scheduled', 1, 1), ($2, 'other', 1, 'scheduled', 1, 1)`, [ids.cycle, ids.otherCycle]);
  await pool.query(`INSERT INTO innings (cycle_id, number, batting_team_id, bowling_team_id, next_batter_index, status)
    VALUES ($1, 1, $3, $4, 2, 'scheduled'), ($2, 1, $3, $4, 2, 'scheduled')`,
  [ids.cycle, ids.otherCycle, ids.home, ids.away]);
  await pool.query(`INSERT INTO overs (cycle_id, innings, over_no, status, opens_at)
    VALUES ($1, 1, 1, 'open', now()), ($2, 1, 1, 'open', now())`, [ids.cycle, ids.otherCycle]);
}

function insertBall({ cycle = ids.cycle, seq = 1, delivery = 1, total = 4 } = {}) {
  return database.pool.query(`INSERT INTO balls (match_id, seq, cycle_id, innings, over_no, delivery_in_over,
    legal_ball_no, batter_id, non_striker_id, bowler_id, bat_runs, extra_runs, extra_type, is_legal, is_wicket, total_runs, event_payload)
    VALUES ('demo', $1, $2, 1, 1, $3, 1, $4, $5, $6, 4, 0, 'none', true, false, $7, '{}')`,
  [seq, cycle, delivery, ids.striker, ids.partner, ids.bowler, total]);
}

describe('initial schema', () => {
  beforeEach(applyMigration);

  it('requires canonical email and rejects a duplicate canonical email', async () => {
    await insertUser(ids.user, 'fan@example.test');
    await expect(insertUser(ids.user2, 'fan@example.test')).rejects.toMatchObject({ code: '23505', constraint: 'users_email_key' });
    for (const email of ['Fan@example.test', ' fan@example.test ', '\tfan@example.test\n', '']) {
      await expect(insertUser(ids.user2, email)).rejects.toMatchObject({ code: '23514', constraint: 'users_email_normalized' });
    }
  });

  it('rejects unknown user roles and invalid innings counters', async () => {
    await expect(insertUser(ids.user, 'fan@example.test', 'owner')).rejects.toMatchObject({ code: '23514' });
    await insertMatchFixture();
    await expect(database.pool.query('UPDATE innings SET legal_balls = 121 WHERE cycle_id = $1', [ids.cycle]))
      .rejects.toMatchObject({ code: '23514' });
  });

  it('keeps current-cycle pointers and balls within their match', async () => {
    await insertMatchFixture();
    await database.pool.query("UPDATE matches SET current_cycle_id = $1 WHERE id = 'demo'", [ids.cycle]);
    await expect(database.pool.query("UPDATE matches SET current_cycle_id = $1 WHERE id = 'demo'", [ids.otherCycle]))
      .rejects.toMatchObject({ code: '23503', constraint: 'matches_current_cycle_fkey' });
    await expect(insertBall({ cycle: ids.otherCycle })).rejects.toMatchObject({ code: '23503', constraint: 'balls_match_cycle_fkey' });
  });

  it('checks ball totals and protects sequence, delivery position, and history', async () => {
    await insertMatchFixture();
    await expect(insertBall({ total: 5 })).rejects.toMatchObject({ code: '23514', constraint: 'balls_total_runs_valid' });
    await insertBall();
    await expect(insertBall({ delivery: 2 })).rejects.toMatchObject({ code: '23505', constraint: 'balls_pkey' });
    await expect(insertBall({ seq: 2 })).rejects.toMatchObject({ code: '23505', constraint: 'balls_delivery_position_key' });
    await expect(database.pool.query('DELETE FROM overs WHERE cycle_id = $1', [ids.cycle]))
      .rejects.toMatchObject({ code: '23503' });
  });

  it('limits predictions to one per user and over', async () => {
    await insertMatchFixture();
    await insertUser(ids.user, 'fan@example.test');
    const sql = `INSERT INTO predictions (id, user_id, cycle_id, innings, over_no, bucket, status)
      VALUES ($1, $2, $3, 1, 1, '0-5', 'pending')`;
    await database.pool.query(sql, [ids.prediction, ids.user, ids.cycle]);
    await expect(database.pool.query(sql, [ids.prediction2, ids.user, ids.cycle]))
      .rejects.toMatchObject({ code: '23505', constraint: 'predictions_user_over_key' });
  });

  it('requires exactly three highlights in a JSON array', async () => {
    await insertMatchFixture();
    const sql = `INSERT INTO innings_summaries (cycle_id, innings, final_seq, highlights, source)
      VALUES ($1, 1, 1, $2::jsonb, 'fallback')`;
    for (const highlights of ['null', '{}', '["one", "two"]']) {
      await expect(database.pool.query(sql, [ids.cycle, highlights]))
        .rejects.toMatchObject({ code: '23514', constraint: 'innings_summaries_highlights_valid' });
    }
    await database.pool.query(sql, [ids.cycle, '["one", "two", "three"]']);
  });
});
