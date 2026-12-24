import { randomUUID } from 'node:crypto';

// Redis owns the clock and executes prune, count and insert atomically across replicas.
const attempt = `
  local time = redis.call('TIME')
  local now = time[1] * 1000 + math.floor(time[2] / 1000)
  local key = KEYS[1]
  redis.call('ZREMRANGEBYSCORE', key, '-inf', now - 10000)
  if redis.call('ZCARD', key) >= 5 then
    local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
    return tonumber(oldest[2]) + 10000 - now
  end
  redis.call('ZADD', key, now, ARGV[1])
  redis.call('PEXPIRE', key, 11000)
  return 0
`;

export async function chatAttempt(redis, userId) {
  const waitMs = await redis.eval(attempt, 1, `chat:rate:${userId}`, randomUUID());
  if (!Number.isInteger(waitMs) || waitMs < 0 || waitMs > 10000) {
    throw new Error('Invalid chat rate limit response');
  }
  return Math.ceil(waitMs / 1000);
}
