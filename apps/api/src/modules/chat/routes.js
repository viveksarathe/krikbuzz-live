import { Router } from 'express';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { currentMatch, readMessages } from './repository.js';
import { submitMessage } from './service.js';
import { pageSchema, parseMessage } from './validation.js';

const errors = {
  INVALID_INPUT: [400, 'Invalid chat request'],
  MATCH_NOT_FOUND: [404, 'Match not found'],
  MATCH_NOT_LIVE: [409, 'Match is not live'],
  STALE_CYCLE: [409, 'The match cycle changed during moderation'],
  ABUSIVE_CONTENT: [422, 'Message rejected by moderation'],
  RATE_LIMITED: [429, 'Too many chat attempts'],
  CHAT_UNAVAILABLE: [503, 'Chat temporarily unavailable'],
};

function fail(res, code) {
  const [status, message] = errors[code];
  return res.status(status).json({ error: { code, message } });
}

export function createChatRouter({ pool, authConfig, redis, moderate }) {
  const router = Router();
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.get('/:id/chat', async (req, res) => {
    const page = pageSchema.safeParse(req.query);
    if (!page.success) return fail(res, 'INVALID_INPUT');
    try {
      if (!await currentMatch(pool, req.params.id)) return fail(res, 'MATCH_NOT_FOUND');
      const history = await readMessages(pool, req.params.id, page.data);
      return res.json(history);
    } catch {
      return fail(res, 'CHAT_UNAVAILABLE');
    }
  });
  if (!authConfig) return router;
  router.post('/:id/chat', authenticate({ pool, authConfig }), requireRole('fan'), async (req, res) => {
    const text = parseMessage(req.body);
    if (!text) return fail(res, 'INVALID_INPUT');
    try {
      const result = await submitMessage({ pool, redis, moderate }, req.params.id, req.user, text);
      if (result.retryAfter) res.set('Retry-After', String(result.retryAfter));
      return result.error ? fail(res, result.error) : res.status(201).json(result);
    } catch {
      return fail(res, 'CHAT_UNAVAILABLE');
    }
  }, (_error, _req, res, next) => {
    if (res.headersSent) return next(_error);
    return fail(res, 'CHAT_UNAVAILABLE');
  });
  return router;
}
