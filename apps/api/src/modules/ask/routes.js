import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { askMatch } from './service.js';

const input = z.strictObject({
  question: z.string().trim().min(1).refine(text => [...text].length <= 300 && !/[\p{Cc}\p{Cs}]/u.test(text)),
});

export function createAskRouter({ pool, authConfig, redis, planQuestion }) {
  const router = Router();
  if (!authConfig) return router;
  router.post('/:id/ask', authenticate({ pool, authConfig }), requireRole('fan'), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const parsed = input.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: { code: 'INVALID_INPUT', message: 'Enter a question of up to 300 characters' } });
    }
    const result = await askMatch({ pool, redis, planQuestion }, req.params.id, req.user.id, parsed.data.question);
    if (!result) return res.status(404).json({ error: { code: 'MATCH_NOT_FOUND', message: 'Match not found' } });
    if (result.retryAfter) {
      return res.set('Retry-After', String(result.retryAfter)).status(429)
        .json({ error: { code: 'RATE_LIMITED', message: 'Too many questions' } });
    }
    return res.json(result);
  }, (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    return res.status(503).json({ error: { code: 'ASK_UNAVAILABLE', message: 'Ask the Match is temporarily unavailable' } });
  });
  return router;
}
