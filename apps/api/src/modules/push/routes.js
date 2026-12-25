import { Router } from 'express';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { pushPublicKey, removal, subscribe, subscription, unsubscribe } from './service.js';

export function createPushRouter({ pool, authConfig, publicKey }) {
  const router = Router();
  if (!authConfig || !pushPublicKey.safeParse(publicKey).success) return router;
  const path = '/demo/notifications';
  const guard = [authenticate({ pool, authConfig }), requireRole('fan'), (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  }];
  const fail = (res, status, message) => res.status(status).json({ error: { message } });
  router.get(path, ...guard, (_req, res) => res.json({ publicKey }));
  router.post(path, ...guard, async (req, res) => {
    const parsed = subscription.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, 'Unsupported notification subscription');
    const result = await subscribe(pool, 'demo', req.user.id, parsed.data);
    if (result === 'missing') return fail(res, 404, 'Match not found');
    if (result === 'limit') return fail(res, 409, 'This fan has five active notification devices');
    if (result === 'conflict') return fail(res, 409, 'This browser subscription is already registered');
    return res.status(201).json({ enabled: true });
  });
  router.post(path + '/unsubscribe', ...guard, async (req, res) => {
    const parsed = removal.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, 'Invalid notification subscription');
    const found = await unsubscribe(pool, 'demo', req.user.id, parsed.data.endpoint);
    if (!found) return fail(res, 404, 'Notification subscription not found');
    return res.json({ enabled: false });
  });
  return router;
}
