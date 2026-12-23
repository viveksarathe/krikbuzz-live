import { Router } from 'express';
import { loginSchema, signupSchema } from '@krikbuzz/shared/auth';
import { login, signup } from './service.js';

export function createAuthRouter({ pool, authConfig }) {
  const router = Router();
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.post('/signup', async (req, res) => {
    const parsed = signupSchema.safeParse(req.body);
    if (!parsed.success) return invalidInput(res);

    const result = await signup(pool, authConfig, parsed.data);
    if (!result) return res.status(409).json({ error: { code: 'EMAIL_IN_USE', message: 'Email is already registered' } });
    return res.status(201).json(result);
  });

  router.post('/login', async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) return invalidInput(res);

    const result = await login(pool, authConfig, parsed.data);
    if (!result) return res.status(401).json({ error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' } });
    return res.json(result);
  });

  return router;
}

function invalidInput(res) {
  return res.status(400).json({ error: { code: 'INVALID_INPUT', message: 'Invalid authentication request' } });
}
