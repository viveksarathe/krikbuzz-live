import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { expect, it, vi } from 'vitest';
import { createApp } from '../../apps/api/src/app.js';
import { issueToken } from '../../apps/api/src/modules/auth/tokens.js';
import { advanceDelivery } from '../../apps/api/src/modules/match/service.js';
import { processPushJob, pushTypes } from '../../apps/api/src/modules/push/service.js';
import { dispatchBatch } from '../../apps/api/src/realtime/outbox.js';
import { createTestSchema } from './helpers/postgres.js';

it('queues only committed wickets, isolates device ownership, and retires expired endpoints', async () => {
  const database = await createTestSchema();
  const { pool } = database;
  try {
    for (const file of ['apps/api/src/db/migrate.js', 'database/seeds/demo.js']) {
      const result = await database.runScript(file);
      expect(result.code, result.output).toBe(0);
    }
    const authConfig = { secret: randomBytes(32), ttl: '1h' };
    const ids = [randomUUID(), randomUUID()];
    await pool.query(`INSERT INTO users (id,email,name,password_hash) VALUES
      ($1, 'alert-fan@example.test', 'Fan', 'fixture'), ($2, 'other-fan@example.test', 'Other', 'fixture')`, ids);
    const [fan, other] = ids.map(id => 'Bearer ' + issueToken(id, authConfig));
    const publicKey = 'A'.repeat(87);
    const app = createApp({ pool, authConfig, pushKey: publicKey });
    const path = '/api/matches/demo/notifications';
    const endpoint = 'https://fcm.googleapis.com/fcm/send/test-endpoint';
    const body = { endpoint, keys: { p256dh: publicKey, auth: 'A'.repeat(22) } };
    await request(app).get(path).expect(401);
    await request(app).get(path).set('Authorization', fan).expect(200, { publicKey });
    await request(app).post(path).set('Authorization', fan)
      .send({ ...body, endpoint: 'https://fcm.googleapis.com.example.test/fcm/send/no' }).expect(400);
    await request(app).post(path).set('Authorization', fan).send(body).expect(201);
    await request(app).post(path).set('Authorization', other).send(body).expect(409);
    await request(app).post(path + '/unsubscribe').set('Authorization', other).send({ endpoint }).expect(404);

    const send = vi.fn();
    const options = { types: pushTypes, limit: 1, includeAttempts: true };
    const process = (envelope, attempts) => processPushJob(pool, send, envelope, attempts);
    const play = wicket => advanceDelivery(pool, 'demo', ({ innings }) => ({
      batterId: innings.strikerId, nonStrikerId: innings.nonStrikerId, bowlerId: innings.bowlerId,
      batRuns: 0, extraType: 'none', extraRuns: 0,
      ...(wicket && { wicket: { type: 'bowled', batterId: innings.strikerId } }),
    }));
    await play(false);
    expect(await dispatchBatch(pool, process, options)).toBe(0);
    const ball = await play(true);
    expect(await dispatchBatch(pool, process, options)).toBe(1);
    const { rows: [queued] } = await pool.query(
      'SELECT payload FROM outbox_events WHERE event_type = $1', [pushTypes[0]]);
    await process({ type: pushTypes[0], payload: queued.payload }, 0);
    expect(await dispatchBatch(pool, process, options)).toBe(1);
    expect(await dispatchBatch(pool, process, options)).toBe(0);
    expect(send).toHaveBeenCalledExactlyOnceWith(body,
      { seq: ball.seq, runs: 0, wickets: 1, expiresAt: expect.any(Number) }, expect.any(Number));

    await play(true);
    expect(await dispatchBatch(pool, process, options)).toBe(1);
    await request(app).post(path + '/unsubscribe').set('Authorization', fan).send({ endpoint }).expect(200, { enabled: false });
    expect(await dispatchBatch(pool, process, options)).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);

    await request(app).post(path).set('Authorization', fan).send(body).expect(201);
    send.mockRejectedValueOnce(Object.assign(new Error('expired fixture'), { statusCode: 410 }));
    await play(true);
    await dispatchBatch(pool, process, options);
    await dispatchBatch(pool, process, options);
    const { rows } = await pool.query('SELECT active FROM push_subscriptions');
    expect(rows).toEqual([{ active: false }]);
  } finally {
    await database.close();
  }
});
