import { expect, it } from 'vitest';
import { createTestSchema } from './helpers/postgres.js';
import { runSimulator } from '../../apps/api/src/modules/match/simulator.js';

it('serializes simulator ownership, loses it on disconnect, then resumes with the next sequence', async () => {
  const db = await createTestSchema();
  const workers = [];
  const { pool } = db;
  try {
    for (const path of ['apps/api/src/db/migrate.js', 'database/seeds/demo.js']) {
      const result = await db.runScript(path);
      expect(result.code, result.output).toBe(0);
    }
    const start = (intervalMs = 250) => {
      const controller = new AbortController();
      const session = { attempts: 0 };
      const source = { async connect() {
        session.client = await pool.connect();
        session.attempts += 1;
        return session.client;
      } };
      const done = runSimulator(source, { intervalMs, signal: controller.signal, onError: () => {} });
      const worker = { session, stop: () => { controller.abort(); return done; } };
      workers.push(worker);
      return worker;
    };
    const sequences = async () => (await pool.query('SELECT seq FROM balls ORDER BY seq')).rows.map(row => row.seq);
    const opening = start(60000);
    await expect.poll(async () => (await pool.query('SELECT status FROM overs')).rows)
      .toEqual([{ status: 'open' }]);
    expect(await sequences()).toEqual([]);
    await opening.stop();
    // Pool release starts disconnecting the session. Wait for PostgreSQL itself to
    // release the lock before starting the long-interval leader.
    await expect.poll(async () => {
      const { rows } = await pool.query(
        "SELECT pid FROM pg_locks WHERE locktype = 'advisory' AND granted AND pid = $1",
        [opening.session.client.processID],
      );
      return rows;
    }).toEqual([]);
    const leader = start(60000);
    await expect.poll(sequences).toEqual(['1']);
    const follower = start();
    // A second checkout proves the follower finished a failed lock attempt.
    await expect.poll(() => follower.session.attempts).toBeGreaterThanOrEqual(2);
    expect(await sequences()).toEqual(['1']);
    const lockOwners = async () => (await pool.query(`
      SELECT pid FROM pg_locks WHERE locktype = 'advisory' AND granted AND pid = ANY($1::int[])`,
    [[leader.session.client.processID, follower.session.client.processID]])).rows;
    await expect.poll(lockOwners).toEqual([{ pid: leader.session.client.processID }]);
    await leader.session.client.end();
    await leader.stop();
    await expect.poll(async () => {
      const owners = await lockOwners();
      return owners.length === 1 && owners[0].pid === follower.session.client.processID;
    }).toBe(true);
    await expect.poll(async () => (await sequences()).length).toBeGreaterThanOrEqual(2);
    await follower.stop();
    const history = await sequences();
    const resumed = start();
    await expect.poll(async () => (await sequences()).length).toBeGreaterThan(history.length);
    await resumed.stop();
    const all = await sequences();
    expect(all).toEqual(all.map((_, index) => String(index + 1)));
    expect(all.slice(0, history.length)).toEqual(history);
  } finally {
    await Promise.all(workers.map(worker => worker.stop()));
    await db.close();
  }
}, 15000);
