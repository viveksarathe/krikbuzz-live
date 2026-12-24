import { withTransaction } from '../../db/pool.js';
import { lockMatch } from '../match/repository.js';
import { chatAttempt } from './rate-limit.js';
import { currentMatch, insertMessage } from './repository.js';

export async function submitMessage({ pool, redis, moderate }, matchId, user, text) {
  const match = await currentMatch(pool, matchId);
  if (!match) return { error: 'MATCH_NOT_FOUND' };
  if (!match.current_cycle_id || match.status !== 'live') return { error: 'MATCH_NOT_LIVE' };

  const retryAfter = await chatAttempt(redis, user.id);
  if (retryAfter) return { error: 'RATE_LIMITED', retryAfter };
  const approved = await moderate(text);
  if (approved === false) return { error: 'ABUSIVE_CONTENT' };
  if (approved !== true) throw new Error('Invalid moderation response');

  // No database lock is held while waiting for Redis or the provider.
  return withTransaction(pool, async client => {
    const locked = await lockMatch(client, matchId);
    if (!locked) return { error: 'MATCH_NOT_FOUND' };
    if (locked.current_cycle_id !== match.current_cycle_id) return { error: 'STALE_CYCLE' };
    if (locked.status !== 'live') return { error: 'MATCH_NOT_LIVE' };
    return insertMessage(client, matchId, locked.current_cycle_id, user, text);
  });
}
