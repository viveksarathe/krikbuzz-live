import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { withTransaction } from '../../db/pool.js';

export const pushTypes = ['wicket_push_requested', 'wicket_push_delivery'];
const ttlMs = 120000;
const endpoint = z.string().max(2048).regex(/^https:\/\/fcm\.googleapis\.com\/(?:fcm\/send\/|wp\/)[A-Za-z0-9_:-]+$/);
const encoded = z.string().regex(/^[A-Za-z0-9_-]+$/);
export const pushPublicKey = encoded.length(87);
export const subscription = z.strictObject({
  endpoint, keys: z.strictObject({ p256dh: pushPublicKey, auth: encoded.length(22) }),
});
export const removal = z.strictObject({ endpoint });

export function subscribe(pool, matchId, userId, input) {
  return withTransaction(pool, async client => {
    const { rows: [match] } = await client.query('SELECT last_seq FROM matches WHERE id = $1 FOR UPDATE', [matchId]);
    if (!match) return 'missing';
    const { rows: [existing] } = await client.query(
      'SELECT user_id, match_id FROM push_subscriptions WHERE endpoint = $1', [input.endpoint]);
    if (existing && (existing.user_id !== userId || existing.match_id !== matchId)) return 'conflict';
    const { rows: [count] } = await client.query(`
      SELECT count(*)::int AS subscriptions FROM push_subscriptions
      WHERE user_id = $1 AND match_id = $2 AND active AND endpoint <> $3`, [userId, matchId, input.endpoint]);
    if (count.subscriptions >= 5) return 'limit';
    const saved = await client.query(`
      INSERT INTO push_subscriptions (id, user_id, match_id, endpoint, public_key, auth_secret, after_seq)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      ON CONFLICT (endpoint) DO UPDATE SET public_key = EXCLUDED.public_key, auth_secret = EXCLUDED.auth_secret,
        after_seq = CASE WHEN push_subscriptions.active THEN push_subscriptions.after_seq ELSE EXCLUDED.after_seq END,
        active = true
      WHERE push_subscriptions.user_id = EXCLUDED.user_id AND push_subscriptions.match_id = EXCLUDED.match_id`,
    [randomUUID(), userId, matchId, input.endpoint, input.keys.p256dh, input.keys.auth, match.last_seq]);
    return saved.rowCount ? 'saved' : 'conflict';
  });
}

export async function unsubscribe(pool, matchId, userId, url) {
  const result = await pool.query(`
    UPDATE push_subscriptions SET active = false
    WHERE match_id = $1 AND user_id = $2 AND endpoint = $3`, [matchId, userId, url]);
  return result.rowCount > 0;
}

export async function enqueueWicketAlert(client, event) {
  const { matchId, seq, committedAt, score: { runs, wickets } } = event;
  const payload = { matchId, seq, runs, wickets, expiresAt: Date.parse(committedAt) + ttlMs };
  await client.query(`
    INSERT INTO outbox_events (id, match_id, event_type, dedupe_key, payload)
    SELECT $1, $2, $3, $4, $5
    WHERE EXISTS (SELECT 1 FROM push_subscriptions WHERE match_id = $2 AND active AND after_seq < $6)`,
  [randomUUID(), matchId, pushTypes[0], `wicket-push:${matchId}:${seq}`, payload, seq]);
}

export async function processPushJob(pool, send, { type, payload }, attempts) {
  const { matchId, seq, expiresAt, subscriptionId } = payload;
  const remaining = Math.floor((expiresAt - Date.now()) / 1000);
  if (remaining < 1) return;
  if (type === pushTypes[0]) {
    await pool.query(`
      INSERT INTO outbox_events (id, match_id, event_type, dedupe_key, payload)
      SELECT gen_random_uuid(), match_id, $2, $3 || id, $4::jsonb || jsonb_build_object('subscriptionId', id)
      FROM push_subscriptions WHERE match_id = $1 AND active AND after_seq < $5
      ON CONFLICT (dedupe_key) DO NOTHING`,
    [matchId, pushTypes[1], `wicket-delivery:${matchId}:${seq}:`, payload, seq]);
    return;
  }
  const { rows: [device] } = await pool.query(`
    SELECT endpoint, public_key, auth_secret FROM push_subscriptions
    WHERE id = $1 AND match_id = $2 AND active AND after_seq < $3`, [subscriptionId, matchId, seq]);
  if (!device || !endpoint.safeParse(device.endpoint).success) return;
  try {
    await send({ endpoint: device.endpoint, keys: { p256dh: device.public_key, auth: device.auth_secret } },
      { seq, runs: payload.runs, wickets: payload.wickets, expiresAt }, Math.min(120, remaining));
  } catch (error) {
    if ([404, 410].includes(error.statusCode)) {
      await pool.query('UPDATE push_subscriptions SET active = false WHERE id = $1 AND endpoint = $2',
        [subscriptionId, device.endpoint]);
      return;
    }
    if (attempts < 2) throw error;
    console.error('Wicket alert delivery exhausted retries');
  }
}
