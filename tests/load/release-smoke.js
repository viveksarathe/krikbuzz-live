import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:8080');
if (!['http:', 'https:'].includes(origin.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname)) {
  throw new Error('Use an isolated loopback release stack for this smoke test');
}

async function request(path, { body, status = 200 } = {}) {
  const response = await fetch(new URL(path, origin), {
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
    ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  assert.equal(response.status, status, path);
  return response.json();
}

assert.deepEqual(await request('/api/health'), { status: 'ok' });
assert.deepEqual(await request('/api/ready'), { status: 'ready' });
const home = await fetch(origin, { redirect: 'error', signal: AbortSignal.timeout(5000) });
assert.equal(home.status, 200);
assert.match(await home.text(), /Krikbuzz Live/);

const account = { email: `release-${randomUUID()}@example.test`, password: randomUUID() };
const signup = await request('/api/auth/signup', { status: 201, body: { ...account, name: 'Release smoke fan' } });
const login = await request('/api/auth/login', { body: account });
assert.equal(login.user.id, signup.user.id);
assert.equal(login.user.role, 'fan');
assert.equal(typeof login.token, 'string');

const match = await request('/api/matches/demo');
assert(match.lastSeq >= 1, 'Wait for the first simulated delivery before running this test');
const since = match.lastSeq - 1;
const endpoint = new URL(`/ws?matchId=demo&since=${since}`, origin);
endpoint.protocol = origin.protocol === 'https:' ? 'wss:' : 'ws:';
const socket = new WebSocket(endpoint, { origin: origin.origin });
const receipt = await new Promise((resolve, reject) => {
  let cursor = since;
  let syncedThrough;
  const timer = setTimeout(() => reject(new Error('Replay and live delivery did not finish')), 8000);
  socket.on('error', reject);
  socket.on('close', () => reject(new Error('Socket closed before a live delivery was verified')));
  socket.on('message', raw => {
    try {
      const frame = JSON.parse(raw);
      if (frame.type === 'ball') {
        assert.equal(frame.matchId, 'demo');
        assert.equal(frame.seq, ++cursor);
        if (syncedThrough !== undefined) resolve({ since, syncedThrough, liveSeq: cursor });
      } else if (frame.type === 'sync_complete') {
        assert.equal(frame.lastSeq, cursor);
        assert(cursor >= match.lastSeq);
        syncedThrough = cursor;
      }
    } catch (error) {
      reject(error);
    }
  });
  socket.once('close', () => clearTimeout(timer));
}).finally(() => socket.terminate());

console.log(JSON.stringify(receipt));
