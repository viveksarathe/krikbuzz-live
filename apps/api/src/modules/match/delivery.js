import { listSquadPlayers, insertOpeningOver } from './repository.js';
import { settleOver } from '../predictions/service.js';
import { enqueueSummary } from '../summaries/service.js';
import { enqueueWicketAlert } from '../push/service.js';
import { save } from '../commentary/service.js';
import { scoreDelivery } from './scoring.js';
import {
  lockPlayingState, insertBall, saveInnings, saveOver, applyStats, startChase,
  finishCycle, advanceCursor, enqueueBall,
} from './delivery-repository.js';

function hydrate({ innings: i, over: o, previous }, batters, bowlers) {
  const ids = players => players.map(player => player.id);
  return {
    battingOrder: ids(batters), bowlingSquad: ids(bowlers),
    innings: {
      number: i.number, status: i.status, runs: i.runs, extras: i.extras, wickets: i.wickets,
      legalBalls: i.legal_balls, target: i.target, strikerId: i.striker_id, nonStrikerId: i.non_striker_id,
      bowlerId: i.bowler_id, nextBatterIndex: i.next_batter_index,
      freeHitPending: previous?.event_payload.freeHitPending ?? false,
    },
    over: {
      number: o.over_no, status: o.status, runs: o.runs, legalBalls: o.legal_balls,
      deliveries: previous?.over_no === o.over_no ? previous.delivery_in_over : 0,
    },
  };
}

// Cycle through five qualified players. One turn per five overs caps each at 24 legal balls.
function selectBowler(squad, overNo) {
  const rotation = [
    ...squad.filter(player => player.role === 'bowler'),
    ...squad.filter(player => player.role === 'all_rounder'),
  ].slice(0, 5);
  if (rotation.length < 5) throw new Error('Five qualified bowlers required for T20 rotation');
  return rotation[(overNo - 1) % rotation.length].id;
}

function makeEvent(match, seq, delivery, result, winnerTeamId, description) {
  const { ball, overCompleted, inningsCompleted, nextState: { innings } } = result;
  const { runs, wickets, extras, legalBalls, target, freeHitPending } = innings;
  return {
    type: 'ball', matchId: match.matchId, cycleId: match.cycleId, seq,
    ...ball, over: ball.overNo, legalBallInOver: ball.legalBallNo,
    boundary: delivery.boundary ?? null, freeHitPending, overCompleted, inningsCompleted,
    cycleCompleted: inningsCompleted && innings.number === 2, winnerTeamId,
    score: {
      runs, wickets, extras, legalBalls, target,
      overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
      runRate: legalBalls ? 6 * runs / legalBalls : 0,
    },
    ...(description && Object.keys(description).length ? { description } : {}),
    committedAt: new Date().toISOString(), commentary: null,
  };
}

// Use the same scorer and bowler rotation as a committed delivery.
function projectDelivery(state, { description, ...delivery }, bowlers) {
  const result = scoreDelivery(state, delivery);
  const { innings, over } = result.nextState;
  const ball = {
    ...result.ball, boundary: delivery.boundary ?? null, description,
    score: { runs: innings.runs, wickets: innings.wickets },
  };
  if (result.inningsCompleted) return { ball, next: null };
  if (result.overCompleted) {
    innings.bowlerId = selectBowler(bowlers, over.number + 1);
    result.nextState.over = { number: over.number + 1, status: 'open', runs: 0, legalBalls: 0, deliveries: 0 };
  }
  return { ball, next: result.nextState };
}

function determineWinner(innings, teams) {
  if (innings.number !== 2 || innings.status !== 'completed') return null;
  if (innings.runs >= innings.target) return teams.batting_team_id;
  if (innings.runs === innings.target - 1) return null;
  return teams.bowling_team_id;
}

async function transition(client, event, innings, batters, bowlers) {
  const { cycleId, seq, winnerTeamId } = event;
  if (event.cycleCompleted) {
    await finishCycle(client, cycleId, seq, winnerTeamId);
  } else if (event.inningsCompleted) {
    await startChase(client, cycleId, innings.runs + 1, bowlers.map(p => p.id), selectBowler(batters, 1));
    await insertOpeningOver(client, cycleId, 2);
  } else if (event.over < 20 && (event.deliveryInOver === 1 || event.overCompleted)) {
    // Older matches may have started this over before previews were introduced.
    await insertOpeningOver(client, cycleId, innings.number, event.over + 1);
  }
}

// Caller already owns the match row. The chooser is a pure synchronous function
// run against a copy, so it cannot rewrite the authoritative scoring state.
export async function commitDelivery(client, match, seq, chooseDelivery) {
  const { cycleId } = match;
  const persisted = await lockPlayingState(client, cycleId);
  const { batting_team_id: batting, bowling_team_id: bowling } = persisted.innings;
  const players = await listSquadPlayers(client, [batting, bowling]);
  const batters = players.filter(p => p.team_id === batting);
  const bowlers = players.filter(p => p.team_id === bowling);
  const state = hydrate(persisted, batters, bowlers);
  if (selectBowler(bowlers, state.over.number) !== state.innings.bowlerId) {
    throw new Error('Active bowler does not match the rotation');
  }
  const project = (before, candidate) => projectDelivery(before, candidate, bowlers);
  const { description, preparedCommentary, ...delivery } = chooseDelivery(structuredClone(state), {
    cycleId, seq, project, names: new Map(players.map(player => [player.id, player.name])),
  });
  const result = scoreDelivery(state, delivery);
  const { innings, over } = result.nextState;
  const winnerTeamId = determineWinner(innings, persisted.innings);
  const event = makeEvent(match, seq, delivery, result, winnerTeamId, description);

  if (result.overCompleted && !result.inningsCompleted) {
    innings.bowlerId = selectBowler(bowlers, over.number + 1);
  }
  if (result.inningsCompleted && !result.overCompleted) over.status = 'cancelled';

  if (preparedCommentary) {
    const { text, source, model } = preparedCommentary;
    event.commentary = { matchId: event.matchId, cycleId, ballSeq: seq, text, source, model };
  }
  await insertBall(client, event);
  await saveInnings(client, cycleId, seq, innings);
  await saveOver(client, cycleId, innings.number, seq, over);
  if (event.overCompleted || event.inningsCompleted) await settleOver(client, event, over);
  await applyStats(client, cycleId, innings.number, result.deltas.playerStats);
  await transition(client, event, innings, batters, bowlers);
  await advanceCursor(client, event);
  await enqueueBall(client, event);
  if (event.commentary) {
    const { text, source, model } = event.commentary;
    await save(client, event, text, source, model);
  }
  if (event.inningsCompleted) await enqueueSummary(client, event);
  if (event.isWicket) await enqueueWicketAlert(client, event);
  return event;
}
