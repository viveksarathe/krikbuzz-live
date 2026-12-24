import { expect, it } from 'vitest';
import { bucketForRuns, predictionPoints } from '../../apps/api/src/modules/predictions/rules.js';

it.each([[0, '0-5'], [5, '0-5'], [6, '6-10'], [10, '6-10'], [11, '11+'], [30, '11+']])(
  'assigns %i runs to %s', (runs, bucket) => expect(bucketForRuns(runs)).toBe(bucket),
);

it.each([
  ['0-5', '0-5', 10], ['0-5', '6-10', 3], ['0-5', '11+', 0],
  ['6-10', '0-5', 3], ['6-10', '6-10', 10], ['6-10', '11+', 3],
  ['11+', '0-5', 0], ['11+', '6-10', 3], ['11+', '11+', 10],
])('scores %s against %s as %i points', (guess, actual, points) => {
  expect(predictionPoints(guess, actual)).toBe(points);
});

it('rejects invalid totals and unknown buckets', () => {
  for (const runs of [-1, 1.2, NaN, Infinity]) expect(() => bucketForRuns(runs)).toThrow(RangeError);
  expect(() => predictionPoints('0-6', '6-10')).toThrow(RangeError);
  expect(() => predictionPoints('11+', '12+')).toThrow(RangeError);
});
