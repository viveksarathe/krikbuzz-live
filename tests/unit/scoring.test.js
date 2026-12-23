import { describe, expect, it } from 'vitest';
import { scoreDelivery } from '../../apps/api/src/modules/match/scoring.js';

const player = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const battingOrder = Array.from({ length: 11 }, (_, index) => player(index + 1));
const bowlingSquad = Array.from({ length: 11 }, (_, index) => player(index + 21));
const [first, second, incoming] = battingOrder;
const [bowler, otherBowler] = bowlingSquad;

function state(innings = {}, over = {}) {
  return {
    battingOrder: [...battingOrder], bowlingSquad: [...bowlingSquad],
    innings: {
      number: 1, status: 'live', runs: 0, extras: 0, wickets: 0, legalBalls: 0, target: null,
      strikerId: first, nonStrikerId: second, bowlerId: bowler, nextBatterIndex: 2, freeHitPending: false,
      ...innings,
    },
    over: { number: 1, status: 'open', runs: 0, legalBalls: 0, deliveries: 0, ...over },
  };
}

function delivery(current, changes = {}) {
  const { strikerId, nonStrikerId, bowlerId } = current.innings;
  return { batterId: strikerId, nonStrikerId, bowlerId, batRuns: 0, extraRuns: 0, extraType: 'none', ...changes };
}

function afterFive(innings = {}, over = {}) {
  return state({ legalBalls: 5, runs: 2, extras: 2, ...innings }, { status: 'locked', legalBalls: 5, deliveries: 7, runs: 2, ...over });
}

describe('run attribution', () => {
  it.each([
    ['dot ball', {}, 0, 1, 0, 1, 0, 0, false],
    ['single', { batRuns: 1 }, 1, 1, 1, 0, 0, 0, true],
    ['two runs', { batRuns: 2 }, 2, 1, 2, 0, 0, 0, false],
    ['all-run four', { batRuns: 4 }, 4, 1, 4, 0, 0, 0, false],
    ['boundary four', { batRuns: 4, boundary: 4 }, 4, 1, 4, 0, 1, 0, false],
    ['boundary six', { batRuns: 6, boundary: 6 }, 6, 1, 6, 0, 0, 1, false],
    ['wide penalty', { extraType: 'wide', extraRuns: 1 }, 1, 0, 1, 0, 0, 0, false],
    ['wide plus one completed run', { extraType: 'wide', extraRuns: 2 }, 2, 0, 2, 0, 0, 0, true],
    ['wide to boundary', { extraType: 'wide', extraRuns: 5, boundary: 4 }, 5, 0, 5, 0, 0, 0, false],
    ['no-ball penalty', { extraType: 'no_ball', extraRuns: 1 }, 1, 0, 1, 0, 0, 0, false],
    ['no-ball with a single off the bat', { extraType: 'no_ball', extraRuns: 1, batRuns: 1 }, 2, 0, 2, 0, 0, 0, true],
    ['no-ball with a boundary six', { extraType: 'no_ball', extraRuns: 1, batRuns: 6, boundary: 6 }, 7, 0, 7, 0, 0, 1, false],
    ['three byes', { extraType: 'byes', extraRuns: 3 }, 3, 1, 0, 0, 0, 0, true],
    ['leg-bye single', { extraType: 'leg_byes', extraRuns: 1 }, 1, 1, 0, 0, 0, 0, true],
    ['boundary byes', { extraType: 'byes', extraRuns: 4, boundary: 4 }, 4, 1, 0, 0, 0, 0, false],
  ])('scores %s', (_name, changes, runs, legal, conceded, dots, fours, sixes, swap) => {
    const current = state();
    const outcome = delivery(current, changes);
    const result = scoreDelivery(current, outcome);
    expect(result.ball).toMatchObject({
      innings: 1, overNo: 1, deliveryInOver: 1, legalBallNo: legal, batterId: first, totalRuns: runs,
      isLegal: !!legal, isWicket: false, dismissalType: null, dismissedBatterId: null,
    });
    const ballsFaced = legal || Number(outcome.extraType === 'no_ball' && outcome.batRuns > 0);
    expect(result.deltas).toEqual({
      innings: { runs, extras: outcome.extraRuns, wickets: 0, legalBalls: legal },
      over: { runs, legalBalls: legal, deliveries: 1 },
      playerStats: [
        { playerId: first, batRuns: outcome.batRuns, ballsFaced, fours, sixes },
        { playerId: bowler, bowlingLegalBalls: legal, runsConceded: conceded, dots, wickets: 0 },
      ],
    });
    expect(result.nextState.innings).toMatchObject({ runs, extras: outcome.extraRuns, legalBalls: legal,
      strikerId: swap ? second : first, nonStrikerId: swap ? first : second });
    expect(result.nextState.over).toMatchObject({ runs, legalBalls: legal, deliveries: 1, status: 'locked' });
    expect(result.ball).not.toHaveProperty('seq');
  });

  it('scores 4, wide, 1 as six runs from two legal balls and three deliveries without mutating input', () => {
    const initial = state();
    const snapshot = structuredClone(initial);
    const firstDelivery = Object.freeze(delivery(initial, { batRuns: 4, boundary: 4 }));
    const firstResult = scoreDelivery(initial, firstDelivery);
    expect(scoreDelivery(initial, firstDelivery)).toEqual(firstResult);
    const wide = scoreDelivery(firstResult.nextState, delivery(firstResult.nextState, { extraType: 'wide', extraRuns: 1 }));
    const single = scoreDelivery(wide.nextState, delivery(wide.nextState, { batRuns: 1 }));
    expect(initial).toEqual(snapshot);
    expect(single.nextState.innings).toMatchObject({ runs: 6, extras: 1, wickets: 0, legalBalls: 2 });
    expect(single.ball).toMatchObject({ deliveryInOver: 3, legalBallNo: 2 });
  });
});

describe('overs and dismissals', () => {
  it('leaves five legal balls after an illegal delivery and swaps ends on the sixth legal delivery', () => {
    const five = afterFive();
    const wide = scoreDelivery(five, delivery(five, { extraType: 'wide', extraRuns: 1 }));
    expect(wide).toMatchObject({ overCompleted: false, ball: { deliveryInOver: 8, legalBallNo: 5 } });
    const sixth = scoreDelivery(wide.nextState, delivery(wide.nextState));
    expect(sixth).toMatchObject({ overCompleted: true, ball: { deliveryInOver: 9, legalBallNo: 6 },
      nextState: { innings: { strikerId: second, nonStrikerId: first }, over: { number: 1, status: 'completed' } } });
    expect(() => scoreDelivery(sixth.nextState, delivery(sixth.nextState))).toThrow();
  });

  it('rotates twice on an odd sixth-ball run', () => {
    const current = afterFive();
    expect(scoreDelivery(current, delivery(current, { batRuns: 1 })).nextState.innings)
      .toMatchObject({ strikerId: first, nonStrikerId: second });
  });

  it.each(['bowled', 'caught'])('credits a %s wicket and replaces the striker at the same end', type => {
    const current = state();
    const result = scoreDelivery(current, delivery(current, { wicket: { type, batterId: first } }));
    expect(result.ball).toMatchObject({ isWicket: true, dismissedBatterId: first, dismissalType: type });
    expect(result.deltas.playerStats).toMatchObject([{ playerId: first, isOut: true }, { playerId: bowler, wickets: 1, dots: 1 }]);
    expect(result.nextState.innings).toMatchObject({ wickets: 1, strikerId: incoming, nonStrikerId: second, nextBatterIndex: 3 });
  });

  it('replaces a caught striker before swapping ends at the end of an over', () => {
    const current = afterFive();
    const result = scoreDelivery(current, delivery(current, { wicket: { type: 'caught', batterId: first } }));
    expect(result.nextState.innings).toMatchObject({ strikerId: second, nonStrikerId: incoming });
  });

  it('carries a free hit over wides, bars ordinary dismissals, and clears it on a legal ball', () => {
    const current = state();
    const noBall = scoreDelivery(current, delivery(current, { extraType: 'no_ball', extraRuns: 1 }));
    expect(noBall.nextState.innings.freeHitPending).toBe(true);
    const wide = scoreDelivery(noBall.nextState, delivery(noBall.nextState, { extraType: 'wide', extraRuns: 1 }));
    expect(wide.nextState.innings.freeHitPending).toBe(true);
    expect(() => scoreDelivery(wide.nextState, delivery(wide.nextState, { wicket: { type: 'bowled', batterId: first } }))).toThrow();
    expect(scoreDelivery(wide.nextState, delivery(wide.nextState)).nextState.innings.freeHitPending).toBe(false);
  });

  it('keeps the sixth legal-ball slot pending through repeated illegal balls and consumes the free hit before the next over', () => {
    let current = afterFive();
    for (const extraType of ['no_ball', 'wide', 'no_ball', 'wide']) {
      const scored = scoreDelivery(current, delivery(current, { extraType, extraRuns: 1 }));
      expect(scored).toMatchObject({ ball: { legalBallNo: 5 }, overCompleted: false,
        nextState: { innings: { freeHitPending: true } } });
      current = scored.nextState;
    }

    const sixth = scoreDelivery(current, delivery(current));
    expect(sixth).toMatchObject({ ball: { deliveryInOver: 12, legalBallNo: 6 }, overCompleted: true,
      nextState: { innings: { strikerId: second, freeHitPending: false } } });
    const nextOver = state({ ...sixth.nextState.innings, bowlerId: otherBowler }, { number: 2 });
    const result = scoreDelivery(nextOver, delivery(nextOver, { wicket: { type: 'caught', batterId: second } }));
    expect(result.ball).toMatchObject({ overNo: 2, deliveryInOver: 1, legalBallNo: 1, isWicket: true });
  });

  it('accepts an innings-level pending flag restored into an empty over and retains it through illegal deliveries', () => {
    const payload = JSON.parse('{"freeHitPending":true}');
    let current = state({ runs: 1, extras: 1, legalBalls: 6, strikerId: second, nonStrikerId: first,
      bowlerId: otherBowler, freeHitPending: payload.freeHitPending }, { number: 2 });
    for (const extraType of ['wide', 'no_ball', 'no_ball']) {
      const scored = scoreDelivery(current, delivery(current, { extraType, extraRuns: 1 }));
      expect(scored.ball.legalBallNo).toBe(0);
      expect(scored.nextState.innings.freeHitPending).toBe(true);
      current = scored.nextState;
    }
    expect(() => scoreDelivery(current, delivery(current, { wicket: { type: 'bowled', batterId: second } })))
      .toThrow('Unsupported wicket for this delivery');
    const legal = scoreDelivery(current, delivery(current));
    expect(legal).toMatchObject({ ball: { deliveryInOver: 4, legalBallNo: 1 },
      nextState: { innings: { freeHitPending: false } } });
  });
});

describe('innings limits', () => {
  it('ends at 120 legal balls and keeps a final-ball dismissal without introducing a new batter', () => {
    const current = afterFive({ legalBalls: 119 }, { number: 20 });
    const result = scoreDelivery(current, delivery(current, { wicket: { type: 'bowled', batterId: first } }));
    expect(result).toMatchObject({ overCompleted: true, inningsCompleted: true, nextState: { innings: {
      legalBalls: 120, status: 'completed', wickets: 1, strikerId: null, nonStrikerId: second, nextBatterIndex: 2,
    } } });
    expect(() => scoreDelivery(result.nextState, delivery(result.nextState))).toThrow();
  });

  it('ends all-out in a partial over without trying to select a twelfth batter', () => {
    const current = state({ wickets: 9, nextBatterIndex: 11, legalBalls: 9 }, { number: 2, status: 'locked', legalBalls: 3, deliveries: 3 });
    const result = scoreDelivery(current, delivery(current, { wicket: { type: 'caught', batterId: first } }));
    expect(result).toMatchObject({ overCompleted: false, inningsCompleted: true, nextState: {
      innings: { status: 'completed', wickets: 10, strikerId: null, nextBatterIndex: 11 }, over: { legalBalls: 4, status: 'locked' },
    } });
  });

  it('ends the chase on a penalty-wide or a fully credited boundary', () => {
    const current = state({ number: 2, target: 20, runs: 19, legalBalls: 1 }, { legalBalls: 1, deliveries: 1, status: 'locked', runs: 19 });
    const wide = scoreDelivery(current, delivery(current, { extraType: 'wide', extraRuns: 1 }));
    expect(wide).toMatchObject({ inningsCompleted: true, overCompleted: false, nextState: { innings: { runs: 20, legalBalls: 1 } } });
    const four = scoreDelivery(current, delivery(current, { batRuns: 4, boundary: 4 }));
    expect(four.nextState.innings).toMatchObject({ runs: 23, status: 'completed' });
    expect(() => scoreDelivery(current, delivery(current, { batRuns: 2 }))).toThrow();
    expect(() => scoreDelivery(current, delivery(current, { extraType: 'no_ball', extraRuns: 1, batRuns: 4, boundary: 4 }))).toThrow();
    expect(() => scoreDelivery(wide.nextState, delivery(wide.nextState))).toThrow();
  });
});

describe('validation', () => {
  it.each([
    { batRuns: -1 }, { extraRuns: -1 }, { batRuns: 1.5 }, { batRuns: 32768 }, { batRuns: 32767, extraRuns: 1, extraType: 'no_ball' },
    { extraRuns: 1 }, { extraType: 'wide', extraRuns: 0 }, { extraType: 'wide', extraRuns: 1, batRuns: 1 },
    { extraType: 'no_ball', extraRuns: 0 }, { extraType: 'no_ball', extraRuns: 2 }, { extraType: 'no_ball', extraRuns: 1, byes: 1 },
    { extraType: 'byes', extraRuns: 0 }, { extraType: 'leg_byes', extraRuns: 1, batRuns: 1 }, { extraType: 'penalty', extraRuns: 5 },
    { batRuns: 2, boundary: 4 }, { extraType: 'byes', extraRuns: 6, boundary: 6 },
    { batterId: second }, { nonStrikerId: first }, { bowlerId: otherBowler }, { batterId: 'not-a-player' },
    { wicket: { type: 'run_out', batterId: second } }, { wicket: { type: 'bowled', batterId: second } },
    { batRuns: 1, wicket: { type: 'caught', batterId: first } },
    { extraType: 'no_ball', extraRuns: 1, wicket: { type: 'bowled', batterId: first } },
    { extraType: 'wide', extraRuns: 1, wicket: { type: 'caught', batterId: first } },
    { extraType: 'byes', extraRuns: 1, wicket: { type: 'bowled', batterId: first } },
    { seq: 1 },
  ])('rejects unsupported or contradictory input %j', changes => {
    const current = state();
    expect(() => scoreDelivery(current, delivery(current, changes))).toThrow();
  });

  it.each([
    [state({ number: 0 })], [state({ number: 3 })], [state({ number: 2 })], [state({ target: 20 })],
    [state({ status: 'scheduled' })], [state({ number: 2, target: 1, runs: 1 })],
    [state({ legalBalls: 120 })], [state({ wickets: 10 })], [state({ wickets: 2 })],
    [state({ nonStrikerId: first })], [state({ strikerId: incoming })], [state({ bowlerId: first })],
    [state({}, { number: 0 })], [state({}, { number: 21 })], [state({}, { number: 2 })],
    [state({}, { status: 'locked', legalBalls: 1, deliveries: 0 })],
    [state({ runs: 1 }, { status: 'locked', runs: 1, deliveries: 1 })],
    [state({ legalBalls: 6 }, { status: 'locked', legalBalls: 6, deliveries: 6 })],
    [{ ...state(), bowlingSquad: [...battingOrder] }],
  ])('rejects invalid innings or over state (%#)', current => {
    expect(() => scoreDelivery(current, delivery(current))).toThrow();
  });

  it('rejects totals that would overflow the PostgreSQL counter types', () => {
    const highRuns = state({ runs: 2147483647, extras: 1 }, { status: 'locked', deliveries: 1, runs: 1 });
    expect(() => scoreDelivery(highRuns, delivery(highRuns, { batRuns: 1 }))).toThrow();
    const highDeliveries = state({ runs: 2147483647, extras: 2147483647 }, { status: 'locked', deliveries: 2147483647, runs: 2147483647 });
    expect(() => scoreDelivery(highDeliveries, delivery(highDeliveries))).toThrow();
  });
});
