import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { budgetedSarvamRequest } from '../../apps/api/src/services/sarvam-budget.js';
import { createTestSchema } from './helpers/postgres.js';

let database;
const url = 'https://api.sarvam.ai/v2/chat/completions';
const body = JSON.stringify({ model: 'sarvam-105b-conversations', max_tokens: 160 });
const config = { SARVAM_BUDGET_INR: '1' };

beforeEach(async () => {
  database = await createTestSchema();
  const migrated = await database.runScript('apps/api/src/db/migrate.js');
  expect(migrated.code, migrated.output).toBe(0);
});
afterEach(async () => { await database?.close(); });

async function used() {
  const { rows: [row] } = await database.pool.query('SELECT used_microrupees FROM sarvam_budget');
  return Number(row.used_microrupees);
}

it('shares reservations across callers and refunds the unused remainder on reported usage', async () => {
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const provider = vi.fn(async () => {
    entered.resolve();
    await release.promise;
    return Response.json({ usage: { prompt_tokens: 770, completion_tokens: 23 } });
  });
  const first = budgetedSarvamRequest(database.pool, config, provider);
  const second = budgetedSarvamRequest(database.pool, config, provider);
  const inFlight = first(url, { body });
  try {
    await entered.promise;
    expect(await used()).toBe(995040);
    await expect(second(url, { body })).rejects.toMatchObject({ status: 402 });
    expect(provider).toHaveBeenCalledTimes(1);
  } finally {
    release.resolve();
    await inFlight;
  }
  expect(await used()).toBe(24825);
  // A new process still sees the journaled spend when making a reservation.
  const restarted = budgetedSarvamRequest(database.pool, config, provider);
  await expect(restarted(url, { body })).rejects.toMatchObject({ status: 402 });
  expect(provider).toHaveBeenCalledTimes(1);
});

it('keeps the reserved amount when a timed-out request has uncertain billing', async () => {
  const provider = vi.fn().mockRejectedValue(new Error('Provider timed out'));
  const send = budgetedSarvamRequest(database.pool, config, provider);
  await expect(send(url, { body })).rejects.toThrow('Provider timed out');
  expect(await used()).toBe(995040);
  await expect(send(url, { body })).rejects.toMatchObject({ status: 402 });
  expect(provider).toHaveBeenCalledTimes(1);
});

it('rejects zero budgets, unsupported models, and invalid limits before sending', async () => {
  const provider = vi.fn();
  const send = budgetedSarvamRequest(database.pool, { SARVAM_BUDGET_INR: '0' }, provider);
  await expect(send(url, { body })).rejects.toMatchObject({ status: 402 });
  await expect(send(url, { body: JSON.stringify({ model: 'unexpected', max_tokens: 160 }) }))
    .rejects.toThrow('budget bounds');
  expect(() => budgetedSarvamRequest(database.pool, { SARVAM_BUDGET_INR: '501' }, provider)).toThrow();
  expect(await used()).toBe(0);
  expect(provider).not.toHaveBeenCalled();
});
