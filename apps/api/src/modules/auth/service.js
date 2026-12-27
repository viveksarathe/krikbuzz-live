import { hashPassword, verifyPassword } from './password.js';
import { findCredentialsByEmail, insertUser } from './repository.js';
import { issueToken } from './tokens.js';

function sessionFor(user, config) {
  const ttl = user.role === 'fan' ? config.fanTtl ?? config.ttl : config.ttl;
  return { token: issueToken(user.id, { secret: config.secret, ttl }), user };
}

export async function signup(pool, authConfig, { email, name, password }) {
  const passwordHash = await hashPassword(password);
  const user = await insertUser(pool, { email, name, passwordHash, role: 'fan' });
  if (user) return sessionFor(user, authConfig);
}

export async function login(pool, authConfig, { email, password }) {
  const account = await findCredentialsByEmail(pool, email);
  const matches = await verifyPassword(password, account?.password_hash);
  if (!account || !matches) return;

  const { id, name, role } = account;
  return sessionFor({ id, email: account.email, name, role }, authConfig);
}
