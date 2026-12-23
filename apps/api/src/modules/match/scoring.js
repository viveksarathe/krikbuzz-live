import { z } from 'zod';

const ballsPerOver = 6;
const oversPerInnings = 20;
const wicketsPerInnings = 10;
const integerMax = 2147483647;
const smallintMax = 32767;
const playerId = z.string().toLowerCase().pipe(z.guid());
const counter = z.int().min(0).max(integerMax);
const runCount = z.int().min(0).max(smallintMax);

const stateSchema = z.object({
  battingOrder: z.array(playerId).length(11),
  bowlingSquad: z.array(playerId).length(11),
  innings: z.object({
    number: z.int().min(1).max(2),
    status: z.enum(['scheduled', 'live', 'completed']),
    runs: counter, extras: counter, wickets: z.int().min(0).max(wicketsPerInnings),
    legalBalls: z.int().min(0).max(oversPerInnings * ballsPerOver),
    target: z.int().positive().max(integerMax).nullable(),
    strikerId: playerId.nullable(), nonStrikerId: playerId.nullable(), bowlerId: playerId,
    nextBatterIndex: z.int().min(2).max(11), freeHitPending: z.boolean(),
  }),
  over: z.object({
    number: z.int().min(1).max(oversPerInnings),
    status: z.enum(['open', 'locked', 'completed', 'scored', 'cancelled']),
    runs: counter, legalBalls: z.int().min(0).max(ballsPerOver), deliveries: counter,
  }),
});

const deliverySchema = z.strictObject({
  batterId: playerId, nonStrikerId: playerId, bowlerId: playerId,
  batRuns: runCount, extraRuns: runCount,
  extraType: z.enum(['none', 'wide', 'no_ball', 'byes', 'leg_byes']),
  boundary: z.union([z.literal(4), z.literal(6)]).nullable().optional(),
  wicket: z.strictObject({ type: z.enum(['bowled', 'caught']), batterId: playerId }).nullable().optional(),
});

export function scoreDelivery(currentState, deliveryInput) {
  const state = stateSchema.parse(currentState);
  const delivery = deliverySchema.parse(deliveryInput);
  validateState(state);
  const { innings, over, battingOrder } = state;
  const { batterId, nonStrikerId, bowlerId, batRuns, extraRuns, extraType, boundary, wicket } = delivery;
  const wide = extraType === 'wide';
  const noBall = extraType === 'no_ball';
  const legal = Number(!wide && !noBall);
  const totalRuns = batRuns + extraRuns;
  validateDelivery(innings, over, delivery, legal, totalRuns);

  const legalBallNo = over.legalBalls + legal;
  const deliveryInOver = over.deliveries + 1;
  const inningsRuns = innings.runs + totalRuns;
  const inningsBalls = innings.legalBalls + legal;
  const wicketDelta = Number(Boolean(wicket));
  const wickets = innings.wickets + wicketDelta;
  const overCompleted = legalBallNo === ballsPerOver;
  const inningsCompleted = inningsBalls === oversPerInnings * ballsPerOver || wickets === wicketsPerInnings
    || (innings.target !== null && inningsRuns >= innings.target);

  // Penalty runs and boundary allowances do not change ends.
  const completedRuns = boundary ? 0 : totalRuns - Number(wide || noBall);
  let strikerId = batterId;
  let nextNonStrikerId = nonStrikerId;
  let nextBatterIndex = innings.nextBatterIndex;
  if (wicket) {
    strikerId = inningsCompleted ? null : battingOrder[nextBatterIndex];
    if (!inningsCompleted) nextBatterIndex += 1;
  }
  if ((completedRuns + Number(overCompleted && !inningsCompleted)) % 2) {
    [strikerId, nextNonStrikerId] = [nextNonStrikerId, strikerId];
  }

  const overRuns = over.runs + totalRuns;
  const freeHitPending = !inningsCompleted && (noBall || (wide && innings.freeHitPending));
  return {
    ball: {
      innings: innings.number, overNo: over.number, deliveryInOver, legalBallNo, batterId, nonStrikerId, bowlerId,
      batRuns, extraRuns, extraType, totalRuns, isLegal: Boolean(legal), isWicket: Boolean(wicket),
      dismissedBatterId: wicket?.batterId ?? null, dismissalType: wicket?.type ?? null,
    },
    deltas: {
      innings: { runs: totalRuns, extras: extraRuns, wickets: wicketDelta, legalBalls: legal },
      over: { runs: totalRuns, legalBalls: legal, deliveries: 1 },
      playerStats: [
        { playerId: batterId, batRuns, ballsFaced: Number(legal || (noBall && batRuns > 0)),
          fours: Number(batRuns === 4 && boundary === 4), sixes: Number(batRuns === 6 && boundary === 6),
          ...(wicket ? { isOut: true } : {}) },
        { playerId: bowlerId, bowlingLegalBalls: legal, runsConceded: batRuns + (wide || noBall ? extraRuns : 0),
          dots: Number(legal && totalRuns === 0), wickets: wicketDelta },
      ],
    },
    nextState: {
      ...state,
      innings: {
        ...innings, status: inningsCompleted ? 'completed' : 'live', runs: inningsRuns, extras: innings.extras + extraRuns,
        legalBalls: inningsBalls, wickets, strikerId, nonStrikerId: nextNonStrikerId, nextBatterIndex, freeHitPending,
      },
      over: { ...over, status: overCompleted ? 'completed' : 'locked', runs: overRuns, legalBalls: legalBallNo, deliveries: deliveryInOver },
    },
    overCompleted,
    inningsCompleted,
  };
}

function validateState({ innings, over, battingOrder, bowlingSquad }) {
  if (innings.status !== 'live' || innings.wickets === wicketsPerInnings || innings.legalBalls === oversPerInnings * ballsPerOver
      || (innings.target !== null && innings.runs >= innings.target)) {
    throw new RangeError('Innings is not accepting deliveries');
  }
  if ((innings.number === 2) !== (innings.target !== null) || innings.extras > innings.runs || innings.wickets > innings.legalBalls) {
    throw new RangeError('Inconsistent innings totals or chase target');
  }
  const expectedOverStatus = over.deliveries === 0 ? 'open' : 'locked';
  const illegalDeliveries = over.deliveries - over.legalBalls;
  if (over.status !== expectedOverStatus || over.legalBalls === ballsPerOver || illegalDeliveries < 0
      || illegalDeliveries > Math.min(over.runs, innings.extras) || (innings.freeHitPending && illegalDeliveries === 0)
      || over.runs > innings.runs || (over.deliveries === 0 && over.runs !== 0)
      || innings.legalBalls !== (over.number - 1) * ballsPerOver + over.legalBalls) {
    throw new RangeError('Inconsistent or closed over');
  }
  const enteredBatters = battingOrder.slice(0, innings.nextBatterIndex);
  if (new Set([...battingOrder, ...bowlingSquad]).size !== 22 || innings.nextBatterIndex !== innings.wickets + 2
      || innings.strikerId === innings.nonStrikerId || !enteredBatters.includes(innings.strikerId)
      || !enteredBatters.includes(innings.nonStrikerId) || !bowlingSquad.includes(innings.bowlerId)) {
    throw new RangeError('Inconsistent innings lineup');
  }
}

function validateDelivery(innings, over, delivery, legal, totalRuns) {
  const { batterId, nonStrikerId, bowlerId, batRuns, extraRuns, extraType, boundary, wicket } = delivery;
  if (batterId !== innings.strikerId || nonStrikerId !== innings.nonStrikerId || bowlerId !== innings.bowlerId) {
    throw new RangeError('Delivery players do not match the active lineup');
  }
  const validRuns = {
    none: extraRuns === 0,
    no_ball: extraRuns === 1,
    wide: batRuns === 0 && extraRuns >= 1,
    byes: batRuns === 0 && extraRuns >= 1,
    leg_byes: batRuns === 0 && extraRuns >= 1,
  };
  if (!validRuns[extraType]) throw new RangeError('Invalid runs for this extra type');
  if (boundary) {
    const boundaryRuns = batRuns || extraRuns - Number(extraType === 'wide');
    if (boundaryRuns !== boundary || (boundary === 6 && batRuns === 0)) throw new RangeError('Invalid boundary allowance');
  }
  if (wicket && (!legal || innings.freeHitPending || totalRuns !== 0 || wicket.batterId !== batterId)) {
    throw new RangeError('Unsupported wicket for this delivery');
  }
  if (totalRuns > smallintMax || innings.runs + totalRuns > integerMax || over.runs + totalRuns > integerMax
      || over.deliveries === integerMax) {
    throw new RangeError('Scoring result exceeds PostgreSQL counter capacity');
  }
  if (innings.target !== null) {
    const needed = innings.target - innings.runs;
    const penalty = Number(extraType === 'wide' || extraType === 'no_ball');
    if (totalRuns > needed && (!boundary || penalty >= needed)) throw new RangeError('Runs exceed the winning allowance');
  }
}
