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

async function pump(room) {
  const { pool, matchId } = room;
  while (room.dirty && room.clients.size) {
    room.dirty = false;
    const clients = [...room.clients];
    const [match] = await readMatches(pool, matchId);
    for (const client of clients) {
      if (!room.clients.has(client)) continue;
      if (!match) reject(client, 'MATCH_NOT_FOUND');
      else if (client.cursor > match.lastSeq) reject(client, 'FUTURE_CURSOR');
    }
    if (!match) continue;

    let since = match.lastSeq;
    for (const client of clients) {
      if (room.clients.has(client)) since = Math.min(since, client.cursor);
    }
    if (since < match.lastSeq) {
      const page = await readBalls(pool, matchId, since, match.lastSeq);
      if (!page.length || page.some((ball, index) => ball.type !== 'ball' || ball.matchId !== matchId
          || ball.seq !== since + index + 1 || ball.seq > match.lastSeq)) {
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
      // Recheck even after the final page to catch a missed publish during replay.
      room.dirty ||= page.at(-1).seq < match.lastSeq || clients.some(client => !client.synced);
    }
    if (!room.dirty) {
      for (const client of clients) {
        if (!client.synced && room.clients.has(client)) {
          client.synced = send(client, JSON.stringify({ type: 'sync_complete', lastSeq: client.cursor }));
        }
      }
    }
  }
}
