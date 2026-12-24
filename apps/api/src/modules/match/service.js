import { randomUUID } from 'node:crypto';
import { commitDelivery } from './delivery.js';
import { withTransaction } from '../../db/pool.js';
import {
  activateMatch, findActiveCycles, insertCycle, insertInnings, insertOpeningOver, insertPlayerStats,
  listSquadPlayers, lockMatch,
} from './repository.js';

export async function initializeMatch(pool, matchId) {
  return withTransaction(pool, client => initializeLockedMatch(client, matchId));
}

async function initializeLockedMatch(client, matchId) {
  const match = await lockMatch(client, matchId);
  if (!match) return null;

  const activeCycles = await findActiveCycles(client, matchId);
  const [activeCycle] = activeCycles;
  if (activeCycles.length > 1 || (activeCycle && activeCycle.id !== match.current_cycle_id)
      || (!activeCycle && match.status === 'live')) {
    throw new Error('Match has inconsistent active cycle state');
  }

  const lastSeq = match.last_seq;
  if (activeCycle) {
    return { matchId, cycleId: activeCycle.id, cycleNo: activeCycle.cycle_no, lastSeq, created: false };
  }

  const players = await listSquadPlayers(client, [match.home_team_id, match.away_team_id]);
  const home = players.filter(player => player.team_id === match.home_team_id);
  const away = players.filter(player => player.team_id === match.away_team_id);
  if (home.length !== 11 || away.length !== 11) throw new Error('Each match squad must have exactly 11 players');
  const bowler = away.find(player => player.role === 'bowler');
  if (!bowler) throw new Error('Away squad must have an opening bowler');

  const cycleId = randomUUID();
  const firstSeq = (BigInt(lastSeq) + 1n).toString();
  const cycle = await insertCycle(client, { cycleId, matchId, firstSeq });
  await insertInnings(client, {
    cycleId, homeTeamId: match.home_team_id, awayTeamId: match.away_team_id,
    strikerId: home[0].id, nonStrikerId: home[1].id, bowlerId: bowler.id,
  });
  await insertOpeningOver(client, cycleId);
  await insertPlayerStats(client, cycleId, players.map(player => player.id));
  await activateMatch(client, matchId, cycleId);
  return { matchId, cycleId, cycleNo: cycle.cycle_no, lastSeq, created: true };
}

export async function advanceDelivery(pool, matchId, chooseDelivery) {
  return withTransaction(pool, async client => {
    const match = await initializeLockedMatch(client, matchId);
    if (!match) return null;
    const seq = Number(BigInt(match.lastSeq) + 1n);
    if (!Number.isSafeInteger(seq)) throw new RangeError('Delivery sequence exceeds safe integer range');
    return commitDelivery(client, match, seq, chooseDelivery);
  });
}
