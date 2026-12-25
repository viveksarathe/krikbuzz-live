import { randomUUID } from 'node:crypto';
import { buckets, predictionPoints } from './rules.js';

export async function lockWindow(client, cycleId, innings, over) {
  const { rows: [window] } = await client.query(`
    SELECT o.status FROM match_cycles c
    JOIN innings i ON i.cycle_id = c.id AND i.number = c.current_innings
    JOIN overs o ON o.cycle_id = i.cycle_id AND o.innings = i.number
    WHERE c.id = $1 AND c.status = 'live' AND i.status = 'live'
      AND o.innings = $2 AND o.over_no = $3 AND o.first_seq IS NULL
    FOR UPDATE OF c, i, o`, [cycleId, innings, over]);
  return window?.status === 'open';
}

export async function insertPrediction(client, userId, cycleId, { innings, over, bucket }) {
  const { rows: [prediction] } = await client.query(`
    INSERT INTO predictions (id, user_id, cycle_id, innings, over_no, bucket, status)
    VALUES ($1, $2, $3, $4, $5, $6, 'pending')
    ON CONFLICT ON CONSTRAINT predictions_user_over_key DO NOTHING
    RETURNING id, user_id AS "userId", cycle_id AS "cycleId", innings, over_no AS "over",
      bucket, points, status, created_at AS "createdAt", scored_at AS "scoredAt"`,
  [randomUUID(), userId, cycleId, innings, over, bucket]);
  return prediction;
}

export async function readPredictions(pool, matchId, userId) {
  const { rows } = await pool.query(`
    SELECT m.current_cycle_id AS "cycleId", p.id, p.user_id AS "userId", p.innings,
      p.over_no AS "over", p.bucket, p.points, p.status, p.created_at AS "createdAt",
      p.scored_at AS "scoredAt", o.actual_bucket AS "actualBucket",
      CASE WHEN p.status = 'scored' THEN o.runs END AS "actualRuns"
    FROM matches m
    LEFT JOIN predictions p ON p.cycle_id = m.current_cycle_id AND p.user_id = $2
    LEFT JOIN overs o ON o.cycle_id = p.cycle_id AND o.innings = p.innings AND o.over_no = p.over_no
    WHERE m.id = $1 ORDER BY p.innings, p.over_no`, [matchId, userId]);
  if (!rows.length) return null;
  return { cycleId: rows[0].cycleId, predictions: rows.filter(row => row.id) };
}

export async function readLeaderboard(pool, matchId) {
  const { rows } = await pool.query(`
    SELECT m.current_cycle_id AS "cycleId", ranked.*
    FROM matches m
    LEFT JOIN LATERAL (
      SELECT u.id AS "userId", u.name, sum(p.points)::int AS points,
        count(*)::int AS "predictionCount", dense_rank() OVER (ORDER BY sum(p.points) DESC)::int AS rank
      FROM predictions p JOIN users u ON u.id = p.user_id
      WHERE p.cycle_id = m.current_cycle_id AND p.status = 'scored'
      GROUP BY u.id
    ) ranked ON true
    WHERE m.id = $1 ORDER BY ranked.rank, ranked."userId"`, [matchId]);
  if (!rows.length) return null;
  const leaderboard = rows.filter(row => row.userId).map(({ userId, name, points, predictionCount, rank }) =>
    ({ userId, name, points, predictionCount, rank }));
  return { cycleId: rows[0].cycleId, leaderboard };
}

export async function cancelRemaining(client, { cycleId, innings, over }) {
  await client.query(`
    UPDATE overs SET status = 'cancelled'
    WHERE cycle_id = $1 AND innings = $2 AND over_no > $3 AND status = 'open'`, [cycleId, innings, over]);
  await client.query(`
    UPDATE predictions p SET status = 'cancelled'
    FROM overs o WHERE p.cycle_id = $1 AND p.innings = $2 AND p.over_no >= $3 AND p.status = 'pending'
      AND o.cycle_id = p.cycle_id AND o.innings = p.innings AND o.over_no = p.over_no
      AND o.status = 'cancelled'`, [cycleId, innings, over]);
}

export async function scorePredictions(client, { cycleId, innings, over }, actual) {
  const key = [cycleId, innings, over];
  const completed = await client.query(`
    UPDATE overs SET actual_bucket = $4
    WHERE cycle_id = $1 AND innings = $2 AND over_no = $3 AND status = 'completed' AND actual_bucket IS NULL`,
  [...key, actual]);
  if (!completed.rowCount) return false;
  const points = buckets.map(bucket => predictionPoints(bucket, actual));
  const scored = await client.query(`
    UPDATE predictions SET status = 'scored', scored_at = clock_timestamp(),
      points = CASE bucket WHEN '0-5' THEN $4::smallint WHEN '6-10' THEN $5::smallint WHEN '11+' THEN $6::smallint END
    WHERE cycle_id = $1 AND innings = $2 AND over_no = $3 AND status = 'pending'`, [...key, ...points]);
  if (!scored.rowCount) return false;
  await client.query(`
    UPDATE overs SET status = 'scored' WHERE cycle_id = $1 AND innings = $2 AND over_no = $3`, key);
  return true;
}

export async function enqueueLeaderboard(client, { matchId, seq }) {
  const snapshot = await readLeaderboard(client, matchId);
  const payload = { matchId, asOfSeq: seq, ...snapshot };
  await client.query(`
    INSERT INTO outbox_events (id, match_id, event_type, dedupe_key, payload)
    VALUES ($1, $2, 'leaderboard', $3, $4)`,
  [randomUUID(), matchId, `leaderboard:${matchId}:${seq}`, payload]);
}
