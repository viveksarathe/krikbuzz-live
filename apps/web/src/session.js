export const sessionKey = 'krikbuzz:session:v1';

function write(storage, session) {
  try {
    const cache = globalThis[storage];
    if (session) cache.setItem(sessionKey, JSON.stringify(session));
    else cache.removeItem(sessionKey);
    return true;
  } catch {
    return false;
  }
}

export function storeSession(session) {
  const remembered = session?.user.role === 'fan' && write('localStorage', session);
  if (!remembered) write('localStorage', null);
  // Keep admin credentials tab-scoped and use the tab as a fallback when persistent storage is blocked.
  write('sessionStorage', remembered ? null : session);
}

function parseSession(raw, storage) {
  try {
    const session = JSON.parse(raw);
    const parts = session?.token?.split('.');
    if (parts?.length !== 3 || !parts.every(Boolean) || typeof session.user?.id !== 'string' ||
        typeof session.user.name !== 'string' || !['fan', 'admin'].includes(session.user.role)) return null;
    if (storage === 'localStorage' && session.user.role !== 'fan') return null;
    // The server verifies the signature and role on every protected request.
    const claims = JSON.parse(atob(parts[1].replaceAll('-', '+').replaceAll('_', '/')));
    if (Number.isSafeInteger(claims.exp) && claims.exp * 1000 > Date.now()) return session;
  } catch {
    // Ignore malformed or unavailable browser storage.
  }
  return null;
}

function read(storage) {
  try {
    const raw = globalThis[storage].getItem(sessionKey);
    if (!raw) return null;
    const session = parseSession(raw, storage);
    if (!session) write(storage, null);
    return session;
  } catch {
    return null;
  }
}

export function loadSession() {
  const tab = read('sessionStorage');
  if (tab?.user.role === 'admin') return tab;
  const saved = read('localStorage');
  if (saved) return saved;
  if (tab) storeSession(tab);
  return tab;
}
