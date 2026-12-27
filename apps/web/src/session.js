const key = 'krikbuzz:session:v1';

export function storeSession(session) {
  try {
    if (session) globalThis.sessionStorage.setItem(key, JSON.stringify(session));
    else globalThis.sessionStorage.removeItem(key);
  } catch {
    // Sign-in still works in memory when browser storage is unavailable.
  }
}

export function loadSession() {
  try {
    const session = JSON.parse(globalThis.sessionStorage.getItem(key));
    const payload = session?.token?.split('.')[1];
    if (payload && typeof session.user?.id === 'string' && typeof session.user.name === 'string' &&
        ['fan', 'admin'].includes(session.user.role)) {
      // The API still verifies the signature and role on every protected request.
      const claims = JSON.parse(atob(payload.replaceAll('-', '+').replaceAll('_', '/')));
      if (Number.isSafeInteger(claims.exp) && claims.exp * 1000 > Date.now()) return session;
    }
  } catch {
    // Ignore malformed or unavailable browser storage.
  }
  storeSession(null);
  return null;
}
