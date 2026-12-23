import { z } from 'zod';
import { findUserById } from '../modules/auth/repository.js';
import { verifyToken } from '../modules/auth/tokens.js';

const sessionClaims = z.object({ sub: z.uuid(), exp: z.int().positive() });

export function authenticate({ pool, authConfig }) {
  return async (req, res, next) => {
    const bearer = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i.exec(req.get('Authorization') ?? '');
    if (!bearer) return unauthorized(res);

    let claims;
    try {
      claims = sessionClaims.safeParse(verifyToken(bearer[1], authConfig));
    } catch {
      return unauthorized(res);
    }
    if (!claims.success) return unauthorized(res);

    const user = await findUserById(pool, claims.data.sub);
    if (!user) return unauthorized(res);
    req.user = user;
    return next();
  };
}

export function requireRole(role) {
  return (req, res, next) => {
    if (!req.user) return unauthorized(res);
    if (req.user.role !== role) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Insufficient permissions' } });
    }
    return next();
  };
}

function unauthorized(res) {
  return res.set('WWW-Authenticate', 'Bearer').status(401)
    .json({ error: { code: 'UNAUTHORIZED', message: 'Valid authentication required' } });
}
