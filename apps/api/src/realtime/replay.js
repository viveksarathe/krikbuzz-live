import { WebSocket } from 'ws';
import { readBalls, readMatches } from '../modules/match/reads.js';

const maxBufferedBytes = 1024 * 1024;

export function send(client, frame) {
  const { socket } = client;
  if (socket.readyState !== WebSocket.OPEN) return false;
  if (socket.bufferedAmount + Buffer.byteLength(frame) > maxBufferedBytes) {
    client.close(1013);
    return false;
  }
  socket.send(frame);
  return true;
}

function reject(client, code) {
  send(client, JSON.stringify({ type: 'error', code }));
  client.close(1008);
}

// A room holds one pending wakeup, even when thousands of Redis messages
// arrive during a blocked read. PostgreSQL supplies the actual ordered frames.
export function wake(room) {
  room.dirty = true;
  if (room.running) return;
  room.running = true;
  pump(room).catch(() => {
    for (const client of room.clients) client.close(1011);
  }).finally(() => {
    room.running = false;
    if (room.dirty && room.clients.size) wake(room);
  });
}


async function sendPage(room, clients, through) {
  let since = through;
  for (const client of clients) since = Math.min(since, client.cursor);
  const page = await readBalls(room.pool, room.matchId, since, through);
  if (!page.length || page.some((ball, index) => ball.type !== 'ball' || ball.matchId !== room.matchId
      || ball.seq !== since + index + 1 || ball.seq > through)) {
    throw new Error('Invalid replay page');
  }
  for (const ball of page) {
    const frame = JSON.stringify(ball);
    for (const client of clients) {
      if (room.clients.has(client) && client.cursor + 1 === ball.seq && send(client, frame)) {
        client.cursor = ball.seq;
      }
    }
  }
  return page.at(-1).seq;
}

// One shared historical page per room can run alongside the live pump.
// Only the historical reader advances unsynced cursors below the checkpoint.
function replayHistory(room, clients, through) {
  if (!clients.length || room.replaying) return;
  room.replaying = true;
  sendPage(room, clients, through).catch(() => {
    for (const client of clients) {
      if (room.clients.has(client)) client.close(1011);
    }
  }).finally(() => {
    room.replaying = false;
    // Recheck even after the final page to catch a missed publish during replay.
    if (room.clients.size) wake(room);
  });
}

async function pump(room) {
  while (room.dirty && room.clients.size) {
    room.dirty = false;
    const clients = [...room.clients];
    const [match] = await readMatches(room.pool, room.matchId);
    const history = [];
    const live = [];
    const caughtUp = [];
    for (const client of clients) {
      if (!room.clients.has(client)) continue;
      if (!match) reject(client, 'MATCH_NOT_FOUND');
      else if (client.cursor > match.lastSeq) reject(client, 'FUTURE_CURSOR');
      else if (client.cursor < match.lastSeq) {
        if (client.synced) live.push(client);
        else history.push(client);
      } else if (!client.synced) caughtUp.push(client);
    }
    if (!match) continue;

    replayHistory(room, history, match.lastSeq);
    if (live.length) {
      const last = await sendPage(room, live, match.lastSeq);
      if (last < match.lastSeq) room.dirty = true;
    }
    if (!room.dirty) {
      for (const client of caughtUp) {
        if (room.clients.has(client)) {
          client.synced = send(client, JSON.stringify({ type: 'sync_complete', lastSeq: client.cursor }));
        }
      }
    }
  }
}
