import request from 'supertest';
import { expect, it, vi } from 'vitest';
import { createApp } from '../../apps/api/src/app.js';
import { advanceDelivery, initializeMatch } from '../../apps/api/src/modules/match/service.js';
import { processSummary, summaryRequestType } from '../../apps/api/src/modules/summaries/service.js';
import { dispatchBatch } from '../../apps/api/src/realtime/outbox.js';
import { createTestSchema } from './helpers/postgres.js';

it('settles two durable innings requests across rollover with verified facts and bounded fallback', async () => {
  const db = await createTestSchema();
  const { pool } = db;
  try {
    for (const file of ['apps/api/src/db/migrate.js', 'database/seeds/demo.js']) {
      const result = await db.runScript(file);
      expect(result.code, result.output).toBe(0);
    }
    const app = createApp({ pool });
    const path = '/api/matches/demo/summaries';
    const play = wicket => advanceDelivery(pool, 'demo', ({ innings }) => ({
      batterId: innings.strikerId, nonStrikerId: innings.nonStrikerId, bowlerId: innings.bowlerId,
      batRuns: 0, extraType: wicket ? 'none' : 'wide', extraRuns: wicket ? 0 : 1,
      ...(wicket ? { wicket: { type: 'bowled', batterId: innings.strikerId } } : {}),
    }));
    for (let i = 0; i < 10; i++) await play(true);
    const final = await play(false);
    expect(final.cycleCompleted).toBe(true);
    expect((await initializeMatch(pool, 'demo')).cycleId).not.toBe(final.cycleId);
    await request(app).get(path).expect(200, { summaries: [] });
    await request(app).get('/api/matches/missing/summaries').expect(404);

    const broadcast = vi.fn();
    await dispatchBatch(pool, broadcast);
    expect(broadcast.mock.calls.some(([event]) => event.type === summaryRequestType)).toBe(false);
    const selector = vi.fn().mockResolvedValueOnce(['total', 'wickets', 'overs'])
      .mockResolvedValue(['total', 'total', 'overs']);
    const process = ({ payload }, attempts) => processSummary(pool, selector, payload, attempts, 'fixture');
    const options = { types: [summaryRequestType], includeAttempts: true, limit: 1 };
    expect(await dispatchBatch(pool, process, options)).toBe(1);
    expect(await dispatchBatch(pool, process, options)).toBe(1);
    expect(await dispatchBatch(pool, process, options)).toBe(0);
    for (let i = 0; i < 2; i++) {
      await pool.query("UPDATE outbox_events SET available_at = now() WHERE event_type = $1 AND published_at IS NULL",
        [summaryRequestType]);
      expect(await dispatchBatch(pool, process, options)).toBe(1);
    }
    expect(await dispatchBatch(pool, process, options)).toBe(0);
    const { body } = await request(app).get(path).expect(200);
    expect(body.summaries).toMatchObject([
      { cycleId: final.cycleId, innings: 2, finalSeq: 11, source: 'fallback',
        highlights: [{ text: '1 run scored.', sourceSeqs: [11] }, { id: 'wickets' }, { id: 'overs' }] },
      { cycleId: final.cycleId, innings: 1, finalSeq: 10, source: 'ai',
        highlights: [{ id: 'total' }, { id: 'wickets' }, { id: 'overs' }] },
    ]);
    expect(selector).toHaveBeenCalledTimes(4);
    const events = await pool.query("SELECT payload FROM outbox_events WHERE event_type = 'innings_summary'");
    expect(events.rowCount).toBe(2);
    await processSummary(pool, selector, events.rows[0].payload, 0, 'fixture');
    expect(selector).toHaveBeenCalledTimes(4);
  } finally {
    await db.close();
  }
});
