import jwt from 'jsonwebtoken';

const tokenIssuer = 'krikbuzz-live';
const tokenAudience = 'krikbuzz-api';
const tokenAlgorithm = 'HS256';

export function issueToken(userId, { secret, ttl }) {
  return jwt.sign({}, secret, {
    subject: userId,
    issuer: tokenIssuer,
    audience: tokenAudience,
    algorithm: tokenAlgorithm,
    expiresIn: ttl,
  });
}

export function verifyToken(token, { secret }) {
  return jwt.verify(token, secret, {
    issuer: tokenIssuer,
    audience: tokenAudience,
    algorithms: [tokenAlgorithm],
  });
}
