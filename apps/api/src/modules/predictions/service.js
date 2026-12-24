import { withTransaction } from '../../db/pool.js';
import { lockMatch } from '../match/repository.js';
import { bucketForRuns } from './rules.js';
import { cancelRemaining, enqueueLeaderboard, insertPrediction, lockWindow, scorePredictions } from './repository.js';

export async function submitPrediction(pool, matchId, userId, guess) {
  return withTransaction(pool, async client => {
    const match = await lockMatch(client, matchId);
    if (!match) return null;
    const cycleId = match.current_cycle_id;
    if (guess.cycleId && guess.cycleId !== cycleId) return { conflict: 'STALE_CYCLE' };
    if (match.status !== 'live' || !await lockWindow(client, cycleId, guess.innings, guess.over)) {
      return { conflict: 'WINDOW_CLOSED' };
    }
    const prediction = await insertPrediction(client, userId, cycleId, guess);
    return prediction ?? { conflict: 'DUPLICATE_PREDICTION' };
  });
}

// Called under the delivery transaction's match lock, after saving the final over.
export async function settleOver(client, event, over) {
  if (event.inningsCompleted) await cancelRemaining(client, event);
  if (over.status !== 'completed') return;
  const changed = await scorePredictions(client, event, bucketForRuns(over.runs));
  if (changed) await enqueueLeaderboard(client, event);
}
