import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

async function claim(pool, token) {
  // One statement commits the lease before any network operation.
  const { rows } = await pool.query(`
    WITH pending AS (
      SELECT id FROM outbox_events
      WHERE published_at IS NULL AND available_at <= now()
        AND (lease_until IS NULL OR lease_until <= now())
        AND event_type IN ('ball', 'chat', 'leaderboard', 'commentary', 'innings_summary', 'match_state')
      ORDER BY available_at, created_at, id
      LIMIT 20 FOR UPDATE SKIP LOCKED
    )
    UPDATE outbox_events e SET lease_token = $1, lease_until = now() + interval '15 seconds'
    FROM pending WHERE e.id = pending.id
    RETURNING e.id, e.match_id, e.event_type, e.payload`, [token]);
  return rows;
}

export async function dispatchBatch(pool, publish) {
  const token = randomUUID();
  const rows = await claim(pool, token);
  await Promise.all(rows.map(async row => {
    const { id, match_id: matchId, event_type: type, payload } = row;
    try {
      await publish({ eventId: id, type, matchId, cycleId: payload.cycleId, payload });
    } catch {
      await pool.query(`
        UPDATE outbox_events SET attempts = attempts + 1, last_error = 'Publish failed',
          available_at = now() + interval '1 second' * (1 << LEAST(attempts, 5)),
          lease_until = NULL, lease_token = NULL
        WHERE id = $1 AND lease_token = $2`, [id, token]);
      return;
    }
    // A crash here can repeat a publication. A stale worker cannot clear a new lease.
    await pool.query(`
      UPDATE outbox_events SET published_at = clock_timestamp(), last_error = NULL,
        lease_until = NULL, lease_token = NULL
      WHERE id = $1 AND lease_token = $2`, [id, token]);
  }));
  return rows.length;
}

export async function runDispatcher(pool, publish, signal) {
  while (!signal.aborted) {
    let delay = 100;
    try {
      if (await dispatchBatch(pool, publish)) continue;
    } catch {
      console.error('Outbox dispatch failed, retrying');
      delay = 1000;
    }
    if (!signal.aborted) await sleep(delay, undefined, { signal }).catch(error => {
      if (error.name !== 'AbortError') throw error;
    });
  }
}
