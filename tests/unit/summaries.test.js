import { expect, it } from 'vitest';
import { highlightCandidates, selectHighlights } from '../../apps/api/src/modules/summaries/service.js';

const balls = [{
  seq: 8, innings: 2, over: 1, totalRuns: 1, batRuns: 0, isLegal: false,
  extraType: 'wide', extraRuns: 1, batterId: 'batter', bowlerId: 'bowler',
  score: { runs: 1, wickets: 0, legalBalls: 0, overs: '0.0' },
}];

it('uses three grounded facts even for a chase ended by one wide', () => {
  const candidates = highlightCandidates(balls, { players: [{ id: 'batter', name: 'Ari Vale' }] });
  expect(candidates.slice(0, 3).map(item => [item.id, item.text, item.sourceSeqs])).toEqual([
    ['total', '1 run scored.', [8]],
    ['wickets', '0 wickets lost.', [8]],
    ['overs', '0.0 overs completed.', [8]],
  ]);
  expect(selectHighlights(candidates, ['overs', 'total', 'wickets'])).toEqual([
    candidates[2], candidates[0], candidates[1],
  ]);
  expect(() => selectHighlights(candidates, ['total', 'total', 'wickets'])).toThrow();
  expect(() => selectHighlights(candidates, ['total', 'wickets', 'invented'])).toThrow();
});
