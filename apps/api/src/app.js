import { createAskRouter } from './modules/ask/routes.js';
import { createCommentaryRouter } from './modules/commentary/routes.js';
import { createChatRouter } from './modules/chat/routes.js';
import { createPredictionRouter } from './modules/predictions/routes.js';
import { createMatchRouter } from './modules/match/routes.js';
import express from 'express';
import helmet from 'helmet';
import { createAuthRouter } from './modules/auth/routes.js';
import { createSummaryRouter } from './modules/summaries/routes.js';
import { createPushRouter } from './modules/push/routes.js';

export function createApp({ checkReady, pool, authConfig, redis, moderate, planQuestion, pushKey } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(express.json({ limit: '16kb' }));

  // Liveness only: never make this endpoint depend on database availability.
  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));

  // Readiness is separate, and only succeeds when configured dependencies respond.
  app.get('/api/ready', async (_req, res) => {
    try {
      if (!checkReady || !(await checkReady())) {
        return res.status(503).json({ status: 'not_ready' });
      }
      return res.json({ status: 'ready' });
    } catch {
      return res.status(503).json({ status: 'not_ready' });
    }
  });

  if (pool) {
    app.use('/api/matches', createMatchRouter({ pool, authConfig }));
    app.use('/api/matches', createPredictionRouter({ pool, authConfig }));
    app.use('/api/matches', createCommentaryRouter(pool));
    app.use('/api/matches', createSummaryRouter(pool));
    app.use('/api/matches', createPushRouter({ pool, authConfig, publicKey: pushKey }));
    app.use('/api/matches', createAskRouter({ pool, authConfig, redis, planQuestion }));
    app.use('/api/matches', createChatRouter({ pool, authConfig, redis, moderate }));
  }
  if (pool && authConfig) app.use('/api/auth', createAuthRouter({ pool, authConfig }));

  app.use((_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } }));
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.type === 'entity.parse.failed') {
      return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Invalid JSON request' } });
    }
    if (error.type === 'entity.too.large') {
      return res.status(413).json({ error: { code: 'BODY_TOO_LARGE', message: 'Request body is too large' } });
    }
    return res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Unexpected server error' } });
  });
  return app;
}
