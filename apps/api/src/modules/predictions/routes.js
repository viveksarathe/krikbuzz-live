import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { readLeaderboard, readPredictions } from './repository.js';
import { buckets } from './rules.js';
import { submitPrediction } from './service.js';

const prediction = z.strictObject({
  innings: z.int().min(1).max(2),
  over: z.int().min(1).max(20),
  bucket: z.enum(buckets),
  cycleId: z.uuid().toLowerCase().optional(),
});

const conflicts = {
  STALE_CYCLE: 'The match has started a different cycle',
  WINDOW_CLOSED: 'This over is not open for predictions',
  DUPLICATE_PREDICTION: 'You already predicted this over',
};

function missing(res) {
  return res.status(404).json({ error: { code: 'MATCH_NOT_FOUND', message: 'Match not found' } });
}

export function createPredictionRouter({ pool, authConfig }) {
  const router = Router();
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.get('/:id/leaderboard', async (req, res) => {
    const snapshot = await readLeaderboard(pool, req.params.id);
    return snapshot ? res.json(snapshot) : missing(res);
  });
  if (!authConfig) return router;
  const fan = [authenticate({ pool, authConfig }), requireRole('fan')];
  router.get('/:id/predictions/me', fan, async (req, res) => {
    const snapshot = await readPredictions(pool, req.params.id, req.user.id);
    return snapshot ? res.json(snapshot) : missing(res);
  });
  router.post('/:id/predictions', fan, async (req, res) => {
    const guess = prediction.safeParse(req.body);
    if (!guess.success) {
      return res.status(400).json({ error: { code: 'INVALID_INPUT', message: 'Invalid prediction' } });
    }
    const result = await submitPrediction(pool, req.params.id, req.user.id, guess.data);
    if (!result) return missing(res);
    if (result.conflict) {
      const code = result.conflict;
      return res.status(409).json({ error: { code, message: conflicts[code] } });
    }
    return res.status(201).json(result);
  });
  return router;
}
