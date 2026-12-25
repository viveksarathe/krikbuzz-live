import webPush from 'web-push';
import { readConfig } from './config.js';
import { createPool } from './db/pool.js';
import { processPushJob, pushTypes } from './modules/push/service.js';
import { runDispatcher } from './realtime/outbox.js';

const { PUSH_VAPID_SUBJECT, PUSH_VAPID_PUBLIC_KEY, PUSH_VAPID_PRIVATE_KEY } = process.env;
if (!PUSH_VAPID_SUBJECT || !PUSH_VAPID_PUBLIC_KEY || !PUSH_VAPID_PRIVATE_KEY) {
  throw new Error('Configure VAPID credentials before starting the wicket alert worker');
}
webPush.setVapidDetails(PUSH_VAPID_SUBJECT, PUSH_VAPID_PUBLIC_KEY, PUSH_VAPID_PRIVATE_KEY);
const pool = createPool(readConfig());
const shutdown = new AbortController();
process.once('SIGINT', () => shutdown.abort());
process.once('SIGTERM', () => shutdown.abort());

function send(device, payload, ttl) {
  return webPush.sendNotification(device, JSON.stringify(payload), {
    TTL: ttl, timeout: 5000, topic: `wicket-${payload.seq}`,
  });
}
try {
  await runDispatcher(pool, (job, attempts) => processPushJob(pool, send, job, attempts),
    shutdown.signal, { types: pushTypes, limit: 4, pollMs: 500, includeAttempts: true });
} finally {
  await pool.end();
}
