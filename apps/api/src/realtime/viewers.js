import { randomUUID } from 'node:crypto';

const keyFor = matchId => 'krikbuzz:viewers:' + matchId;
const leaseMs = 8000;

export function trackViewers(redis) {
  const replica = randomUUID();
  const memberships = new Map();
  return (matchId, occupied) => {
    const key = keyFor(matchId);
    const now = Date.now();
    const member = memberships.get(matchId) ?? replica + ':' + now;
    if (occupied) memberships.set(matchId, member);
    else memberships.delete(matchId);
    const update = occupied
      ? redis.multi().zremrangebyscore(key, '-inf', now)
        .zadd(key, now + leaseMs, member).pexpire(key, leaseMs).exec()
      : redis.zrem(key, member);
    // The lease expires if a replica disappears or Redis is unreachable.
    update.catch(() => {});
  };
}

export async function viewingSince(redis, matchId) {
  if (redis.status !== 'ready') return Infinity;
  try {
    const leases = await redis.zrangebyscore(keyFor(matchId), '(' + Date.now(), '+inf');
    const joinedAt = leases.map(member => Number(member.split(':')[1])).filter(Number.isSafeInteger);
    return Math.min(...joinedAt);
  } catch {
    return Infinity;
  }
}
