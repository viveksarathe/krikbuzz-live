import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadSession, sessionKey, storeSession } from '../../apps/web/src/session.js';

function storage() {
  const values = new Map();
  return {
    setItem: (key, value) => values.set(key, value),
    getItem: key => values.get(key) ?? null,
    removeItem: key => values.delete(key),
  };
}

function session(role, exp = Math.floor(Date.now() / 1000) + 3600) {
  const payload = Buffer.from(JSON.stringify({ exp })).toString('base64url');
  return { token: 'header.' + payload + '.signature', user: { role, id: 'id', name: 'Fan' } };
}

beforeEach(() => {
  vi.stubGlobal('localStorage', storage());
  vi.stubGlobal('sessionStorage', storage());
});
afterEach(() => vi.unstubAllGlobals());

it('migrates a valid fan session and restores it after the original tab closes', () => {
  const fan = session('fan');
  sessionStorage.setItem(sessionKey, JSON.stringify(fan));
  expect(loadSession()).toEqual(fan);
  expect(sessionStorage.getItem(sessionKey)).toBeNull();
  expect(loadSession()).toEqual(fan);
  storeSession(null);
  expect(loadSession()).toBeNull();
});

it('keeps admin sessions in the tab and removes expired tokens', () => {
  storeSession(session('admin'));
  expect(localStorage.getItem(sessionKey)).toBeNull();
  expect(loadSession().user.role).toBe('admin');
  storeSession(session('fan', 1));
  expect(loadSession()).toBeNull();
  expect(localStorage.getItem(sessionKey)).toBeNull();
});

it('falls back to tab storage when persistent storage is blocked', () => {
  vi.stubGlobal('localStorage', undefined);
  const fan = session('fan');
  storeSession(fan);
  expect(loadSession()).toEqual(fan);
});
