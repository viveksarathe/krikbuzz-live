import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

const broadcastTypes = ['ball', 'chat', 'leaderboard', 'commentary', 'innings_summary', 'match_state'];

async function claim(pool, token, types, limit) {
  // One statement commits the lease before any network operation.
  const { rows } = await pool.query(`
    WITH pending AS (
      SELECT id FROM outbox_events
      WHERE published_at IS NULL AND available_at <= now()
        AND (lease_until IS NULL OR lease_until <= now())
        AND event_type = ANY($2::text[])
      ORDER BY available_at, created_at, id
      LIMIT $3 FOR UPDATE SKIP LOCKED
    )
    UPDATE outbox_events e SET lease_token = $1, lease_until = now() + interval '15 seconds'
    FROM pending WHERE e.id = pending.id
    RETURNING e.id, e.match_id, e.event_type, e.payload, e.attempts`, [token, types, limit]);
  return rows;
}

export async function dispatchBatch(pool, publish, { types = broadcastTypes, limit = 20, includeAttempts = false } = {}) {
  const token = randomUUID();
  const rows = await claim(pool, token, types, limit);
  await Promise.all(rows.map(async row => {
    const { id, match_id: matchId, event_type: type, payload } = row;
    try {
      const envelope = { eventId: id, type, matchId, cycleId: payload.cycleId, payload };
      await publish(envelope, ...(includeAttempts ? [row.attempts] : []));
    } catch (error) {
      const retryAfter = Number.isSafeInteger(error?.retryAfterMs) ? Math.ceil(error.retryAfterMs / 1000) : 0;
      await pool.query(`
        UPDATE outbox_events SET attempts = attempts + 1, last_error = 'Publish failed',
          available_at = now() + interval '1 second' * GREATEST($3::bigint, 1 << LEAST(attempts, 5)),
          lease_until = NULL, lease_token = NULL
        WHERE id = $1 AND lease_token = $2`, [id, token, retryAfter]);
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

export async function runDispatcher(pool, publish, signal, { pollMs = 100, isPaused, ...options } = {}) {
  while (!signal.aborted) {
    let delay = pollMs;
    try {
      const paused = isPaused && await isPaused();
      if (!signal.aborted && !paused && await dispatchBatch(pool, publish, options)) continue;
    } catch {
      console.error('Outbox dispatch failed, retrying');
      delay = 1000;
    }
    if (!signal.aborted) await sleep(delay, undefined, { signal }).catch(error => {
      if (error.name !== 'AbortError') throw error;
    });
  }
}
