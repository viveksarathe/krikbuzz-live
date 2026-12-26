import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { viewingSince } from '../../realtime/viewers.js';
import { pending, processBatch, saveScoreUpdates } from './service.js';

// A committed ball with no commentary is the durable request. Redis can be rebuilt
// from this query after a process restart or an empty queue.
async function nextBatch(pool, viewerOnly) {
  const { rows: [pending] } = await pool.query(`
    SELECT b.match_id AS "matchId", b.cycle_id AS "cycleId"
    FROM balls b LEFT JOIN ball_commentary c ON c.match_id = b.match_id AND c.seq = b.seq
    LEFT JOIN commentary_attempts a ON a.match_id = b.match_id AND a.seq = b.seq
    WHERE c.seq IS NULL AND ($1::boolean OR a.seq IS NULL OR (a.attempts < 3 AND a.retry_at <= now()))
    ORDER BY b.match_id, b.seq LIMIT 1`, [viewerOnly]);
  return pending;
}

async function recordFailure(pool, scope, facts) {
  // Count attempts per delivery, independent of the scheduler's job identity.
  await pool.query(`
    INSERT INTO commentary_attempts (match_id, seq, attempts, retry_at)
    SELECT $1, seq, 1, now() + interval '1 second' FROM unnest($2::bigint[]) AS seq
    ON CONFLICT (match_id, seq) DO UPDATE SET
      attempts = LEAST(3, commentary_attempts.attempts + 1),
      retry_at = now() + interval '2 seconds'`, [scope.matchId, facts.map(ball => ball.seq)]);
}

export async function startCommentary(pool, generate, { redis, model, viewerOnly = false, queueName = 'krikbuzz-commentary' }) {
  const connection = new Redis(redis, { maxRetriesPerRequest: null });
  const queue = new Queue(queueName, { connection });
  const cooldownKey = queueName + ':provider-cooldown';
  const providerPaused = () => connection.exists(cooldownKey);
  async function pauseOnProviderError(error) {
    if (error.status === 401 || error.status === 403) {
      await connection.set(cooldownKey, 'authorization-required');
      return true;
    }
    if (error.status === 429 || error.retryAfterMs) {
      const delay = error.retryAfterMs || 60000;
      await connection.eval(`
        local ttl = redis.call('PTTL', KEYS[1])
        if ttl ~= -1 and ttl < tonumber(ARGV[1]) then
          redis.call('SET', KEYS[1], 'rate-limited', 'PX', ARGV[1])
        end`, 1, cooldownKey, delay);
      return true;
    }
    return false;
  }
  const report = () => console.error('Commentary queue unavailable');
  queue.on('error', report);
  let worker;
  async function close() {
    await worker?.close();
    await queue.close();
    connection.disconnect();
  }
  try {
    await queue.setGlobalConcurrency(1);
    await queue.upsertJobScheduler('scan', { every: 1000 }, {
      name: 'commentary',
      opts: {
        removeOnComplete: true, removeOnFail: { count: 20 },
      },
    });
    worker = new Worker(queueName, async () => {
      if (!viewerOnly && await providerPaused()) return 0;
      const scope = await nextBatch(pool, viewerOnly);
      if (!scope) return 0;
      let facts = await pending(pool, { ...scope, viewerOnly });
      if (!facts.length) return 0;
      if (viewerOnly) {
        const since = await providerPaused() ? Infinity : await viewingSince(connection, scope.matchId);
        const eligible = facts.filter(ball => ball.recent && ball.committed.getTime() >= since);
        const fallback = facts.filter(ball => !eligible.includes(ball));
        if (fallback.length) await saveScoreUpdates(pool, fallback);
        facts = eligible;
        if (!facts.length) return 0;
      }
      try {
        return await processBatch(pool, generate, { ...scope, facts, model });
      } catch (error) {
        const paused = await pauseOnProviderError(error);
        if (viewerOnly) return saveScoreUpdates(pool, facts);
        if (!paused) await recordFailure(pool, scope, facts);
        throw new Error('Commentary batch failed');
      }
    }, { connection });
    worker.on('error', report);
    worker.on('failed', () => console.error('Commentary batch failed'));
    await worker.waitUntilReady();
    return { close, providerPaused, pauseOnProviderError };
  } catch (error) {
    await close();
    throw error;
  }
}
