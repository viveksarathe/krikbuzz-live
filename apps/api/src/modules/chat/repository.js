import { randomUUID } from 'node:crypto';

export async function currentMatch(pool, matchId) {
  const { rows: [match] } = await pool.query('SELECT current_cycle_id, status FROM matches WHERE id = $1', [matchId]);
  return match;
}

export async function insertMessage(client, matchId, cycleId, user, text) {
  const { rows: [message] } = await client.query(`
    INSERT INTO chat_messages (id, match_id, cycle_id, user_id, text, created_at)
    VALUES ($1, $2, $3, $4, $5, clock_timestamp())
    RETURNING id, match_id AS "matchId", cycle_id AS "cycleId", user_id AS "userId",
      text, created_at AS "createdAt"`, [randomUUID(), matchId, cycleId, user.id, text]);
  const payload = { ...message, name: user.name };
  await client.query(`
    INSERT INTO outbox_events (id, match_id, event_type, dedupe_key, payload)
    VALUES ($1, $2, 'chat', $3, $4)`, [randomUUID(), matchId, `chat:${message.id}`, payload]);
  return payload;
}

export async function readMessages(pool, matchId, { before, limit }) {
  // Resolve the anchor inside PostgreSQL so no timestamp precision is lost in JavaScript.
  const { rows } = await pool.query(`
    SELECT c.id, c.match_id AS "matchId", c.cycle_id AS "cycleId", c.user_id AS "userId",
      u.name, c.text, c.created_at AS "createdAt"
    FROM chat_messages c JOIN users u ON u.id = c.user_id
    WHERE c.match_id = $1 AND ($2::uuid IS NULL OR (c.created_at, c.id) < (
      SELECT created_at, id FROM chat_messages WHERE match_id = $1 AND id = $2
    ))
    ORDER BY c.created_at DESC, c.id DESC LIMIT $3`, [matchId, before, limit + 1]);
  const messages = rows.slice(0, limit);
  return { messages, nextBefore: rows.length > limit ? messages.at(-1).id : null };
}
