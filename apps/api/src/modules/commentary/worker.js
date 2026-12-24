import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { processBatch } from './service.js';

// A committed ball with no commentary is the durable request. Redis can be rebuilt
// from this query after a process restart or an empty queue.
async function nextBatch(pool) {
  const { rows: [pending] } = await pool.query(`
    SELECT b.match_id AS "matchId", b.cycle_id AS "cycleId"
    FROM balls b LEFT JOIN ball_commentary c ON c.match_id = b.match_id AND c.seq = b.seq
    WHERE c.seq IS NULL ORDER BY b.committed_at, b.match_id, b.seq LIMIT 1`);
  return pending;
}

export async function startCommentary(pool, generate, { redis, model, queueName = 'krikbuzz-commentary' }) {
  const connection = new Redis(redis, { maxRetriesPerRequest: null });
  const queue = new Queue(queueName, { connection });
  const cooldownKey = queueName + ':provider-cooldown';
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
        attempts: 3, backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: true, removeOnFail: { count: 20 },
      },
    });
    worker = new Worker(queueName, async job => {
      if (await connection.exists(cooldownKey)) return 0;
      const scope = await nextBatch(pool);
      if (!scope) return 0;
      try {
        return await processBatch(pool, generate, { ...scope, model });
      } catch {
        // A recurring scan must not immediately bypass the retry delay.
        const delay = [1000, 2000, 60000][Math.min(job.attemptsMade, 2)];
        await connection.set(cooldownKey, '1', 'PX', delay);
        throw new Error('Commentary batch failed');
      }
    }, { connection });
    worker.on('error', report);
    worker.on('failed', () => console.error('Commentary batch failed'));
    await worker.waitUntilReady();
    return { close };
  } catch (error) {
    await close();
    throw error;
  }
}
