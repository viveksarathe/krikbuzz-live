import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createTestSchema } from './helpers/postgres.js';
import { advanceDelivery } from '../../apps/api/src/modules/match/service.js';
import { dispatchBatch } from '../../apps/api/src/realtime/outbox.js';

let db;
beforeEach(async () => {
  db = await createTestSchema();
  for (const path of ['apps/api/src/db/migrate.js', 'database/seeds/demo.js']) {
    const result = await db.runScript(path);
    expect(result.code, result.output).toBe(0);
  }
});
afterEach(async () => { await db?.close(); });

function play() {
  return advanceDelivery(db.pool, 'demo', ({ innings: { strikerId, nonStrikerId, bowlerId } }) => ({
    batterId: strikerId, nonStrikerId, bowlerId, batRuns: 1, extraRuns: 0, extraType: 'none',
  }));
}

it('publishes a committed ball once across concurrent dispatchers', async () => {
  const ball = await play();
  const publish = vi.fn();
  await Promise.all([dispatchBatch(db.pool, publish), dispatchBatch(db.pool, publish)]);
  await dispatchBatch(db.pool, publish);
  expect(publish).toHaveBeenCalledExactlyOnceWith({
    eventId: expect.any(String), matchId: 'demo', type: 'ball', cycleId: ball.cycleId, payload: ball,
  });
  const { rows: [row] } = await db.pool.query('SELECT * FROM outbox_events');
  expect(row).toMatchObject({ published_at: expect.any(Date), lease_token: null, lease_until: null });
});

it('keeps failed publishes pending without leaking error text and retries when due', async () => {
  await play();
  const publish = vi.fn().mockRejectedValueOnce(new Error('private detail'));
  await dispatchBatch(db.pool, publish);
  const { rows: [row] } = await db.pool.query('SELECT * FROM outbox_events');
  expect(row).toMatchObject({ attempts: 1, published_at: null, lease_token: null });
  expect(row.last_error).not.toContain('private detail');
  await dispatchBatch(db.pool, publish);
  expect(publish).toHaveBeenCalledTimes(1);
  await db.pool.query("UPDATE outbox_events SET available_at = now() - interval '1 minute'");
  await dispatchBatch(db.pool, publish);
  expect(publish).toHaveBeenCalledTimes(2);
  expect(publish.mock.calls[1]).toEqual(publish.mock.calls[0]);
});

it('reclaims an expired lease and ignores a late acknowledgement from its former owner', async () => {
  await play();
  const gate = Promise.withResolvers();
  const publish = vi.fn().mockReturnValueOnce(gate.promise);
  const first = dispatchBatch(db.pool, publish);
  try {
    await expect.poll(() => publish.mock.calls.length).toBe(1);
    await db.pool.query("UPDATE outbox_events SET lease_until = now() - interval '1 second'");
    await dispatchBatch(db.pool, publish);
    expect(publish).toHaveBeenCalledTimes(2);
    expect(publish.mock.calls[1]).toEqual(publish.mock.calls[0]);
  } finally {
    gate.resolve();
    await first;
  }
  const { rows: [row] } = await db.pool.query('SELECT * FROM outbox_events');
  expect(row).toMatchObject({ published_at: expect.any(Date), lease_token: null, lease_until: null });
});
