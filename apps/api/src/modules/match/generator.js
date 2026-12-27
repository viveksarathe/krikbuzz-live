import { randomBytes } from 'node:crypto';

// Public match identifiers must not reveal future outcomes.
export function chooseDelivery(state) {
  const bytes = randomBytes(2);
  const delivery = fromDraw(state, bytes);
  return { ...delivery, description: describeDelivery(delivery, bytes[1]) };
}

function describeDelivery(delivery, draw) {
  if (delivery.extraType === 'wide') return { line: 'wide outside off', length: 'short' };
  if (delivery.extraType === 'no_ball') return {};
  if (delivery.wicket?.type === 'bowled') {
    return { line: 'at the stumps', length: 'full', fieldingOutcome: 'hits the stumps' };
  }
  if (delivery.wicket?.type === 'caught') {
    return { line: 'outside off', length: 'short', shot: 'cut', fieldingOutcome: 'caught at point' };
  }

  const options = [
    { line: 'outside off', length: 'full', shot: 'cover drive', direction: 'through cover' },
    { line: 'on leg stump', length: 'full', shot: 'flick', direction: 'through midwicket' },
    { line: 'outside off', length: 'short', shot: 'cut', direction: 'through point' },
  ];
  if (delivery.boundary === 6) {
    return { line: 'on middle stump', length: 'full', shot: 'lofted drive', direction: 'over long-on' };
  }
  if (delivery.batRuns === 0) {
    return { line: 'on off stump', length: 'good length', shot: 'forward defence', fieldingOutcome: 'stopped by the bowler' };
  }
  return options[draw % options.length];
}

export function fromDraw({ innings, over }, [draw, dismissal]) {
  const { strikerId, nonStrikerId, bowlerId, target, runs, freeHitPending } = innings;
  const delivery = { batterId: strikerId, nonStrikerId, bowlerId, batRuns: 0, extraRuns: 0, extraType: 'none' };

  // Two penalty deliveries per over at most, so a cycle always advances.
  if (draw < 12 && over.deliveries - over.legalBalls < 2) {
    return { ...delivery, extraType: draw < 8 ? 'wide' : 'no_ball', extraRuns: 1 };
  }
  if (draw >= 12 && draw < 24 && !freeHitPending) {
    return { ...delivery, wicket: { type: dismissal % 2 ? 'caught' : 'bowled', batterId: strikerId } };
  }

  if (draw >= 224) {
    const boundary = draw < 246 ? 4 : 6;
    return { ...delivery, batRuns: boundary, boundary };
  }
  // Completed runs stop at the winning run. A boundary above keeps its full allowance.
  const completed = draw < 104 ? 0 : draw < 184 ? 1 : draw < 216 ? 2 : 3;
  const needed = target === null ? Infinity : target - runs;
  return { ...delivery, batRuns: Math.min(completed, needed) };
}
