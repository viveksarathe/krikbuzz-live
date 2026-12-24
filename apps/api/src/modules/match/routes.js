import { pipeline } from 'node:stream/promises';
import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { advanceDelivery } from './service.js';
import { chooseDelivery } from './generator.js';
import { readBalls, readMatches, readScorecard } from './reads.js';

const cursor = z.string().regex(/^[0-9]+$/).transform(Number).pipe(z.int().nonnegative());
const emptyBody = z.strictObject({}).optional();

function missing(res) {
  return res.status(404).json({ error: { code: 'MATCH_NOT_FOUND', message: 'Match not found' } });
}

export function createMatchRouter({ pool, authConfig }) {
  const router = Router();
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.get('/', async (_req, res) => res.json({ matches: await readMatches(pool) }));
  router.get('/:id', async (req, res) => {
    const [match] = await readMatches(pool, req.params.id);
    return match ? res.json(match) : missing(res);
  });
  router.get('/:id/scorecard', async (req, res) => {
    const card = await readScorecard(pool, req.params.id);
    return card ? res.json(card) : missing(res);
  });
  router.get('/:id/balls', async (req, res) => {
    const since = cursor.safeParse(req.query.since ?? '0');
    const until = cursor.safeParse(req.query.until ?? String(Number.MAX_SAFE_INTEGER));
    if (!since.success || !until.success) {
      return res.status(400).json({ error: { code: 'INVALID_SINCE', message: 'Expected a nonnegative safe integer' } });
    }
    const [match] = await readMatches(pool, req.params.id);
    if (!match) return missing(res);
    const lastSeq = Math.min(until.data, match.lastSeq);
    if (since.data >= lastSeq) return res.json({ balls: [] });
    res.type('json');
    return pipeline(historyChunks(pool, { id: match.id, lastSeq }, since.data), res);
  });
  if (authConfig) {
    router.post('/:id/simulate', authenticate({ pool, authConfig }), requireRole('admin'), async (req, res) => {
      const unparsed = req.body === undefined && (req.headers['transfer-encoding'] || Number(req.headers['content-length']) > 0);
      if (unparsed || !emptyBody.safeParse(req.body).success) {
        return res.status(400).json({ error: { code: 'INVALID_INPUT', message: 'Simulation accepts an empty request only' } });
      }
      const event = await advanceDelivery(pool, req.params.id, chooseDelivery);
      return event ? res.json(event) : missing(res);
    });
  }
  return router;
}

// Keep the original upper bound across pages. Never hold a DB connection while a slow guest drains.
async function* historyChunks(pool, { id, lastSeq }, since) {
  let cursor = since;
  while (cursor < lastSeq) {
    const balls = await readBalls(pool, id, cursor, lastSeq);
    if (!balls.length || balls.some((ball, index) => ball.seq !== cursor + index + 1)) {
      throw new Error('Non-contiguous match history');
    }
    const prefix = cursor === since ? '{"balls":[' : ',';
    yield prefix + balls.map(ball => JSON.stringify(ball)).join(',');
    cursor = balls.at(-1).seq;
  }
  yield ']}';
}
