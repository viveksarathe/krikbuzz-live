export const buckets = ['0-5', '6-10', '11+'];

export function bucketForRuns(runs) {
  if (!Number.isSafeInteger(runs) || runs < 0) throw new RangeError('Invalid over runs');
  if (runs <= 5) return buckets[0];
  return runs <= 10 ? buckets[1] : buckets[2];
}

export function predictionPoints(guess, actual) {
  const predicted = buckets.indexOf(guess);
  const scored = buckets.indexOf(actual);
  if (predicted < 0 || scored < 0) throw new RangeError('Invalid prediction bucket');
  return [10, 3, 0][Math.abs(predicted - scored)];
}
