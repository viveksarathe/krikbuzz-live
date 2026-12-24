import { createHash } from 'node:crypto';

// The cycle UUID varies the game. A retry at the same cursor repeats the draw.
export function chooseDelivery({ innings, over }, cursor = { innings, over }) {
  const { strikerId, nonStrikerId, bowlerId, target, runs, freeHitPending } = innings;
  const delivery = { batterId: strikerId, nonStrikerId, bowlerId, batRuns: 0, extraRuns: 0, extraType: 'none' };
  const [draw, dismissal] = createHash('sha256').update(JSON.stringify(cursor)).digest();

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
