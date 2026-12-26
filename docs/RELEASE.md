# Local release rehearsal

Use Docker Compose v2, Node 24 for the smoke script, and a clean checkout. This stack serves the production build through Nginx on loopback. PostgreSQL and Redis use named volumes and have no published host ports.

## Start and verify

Create a private environment file outside the checkout and restrict it to its owner. Set `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `DATABASE_URL`, `JWT_SECRET`, and `APP_ORIGIN`. Use a PostgreSQL URL with host `postgres`, port `5432`, URL-encoded credentials and the same database name. JWT secrets use the same base64url format as the development API. Set the browser origin to `http://127.0.0.1:8080` for the default local port, or set `KRIKBUZZ_HTTP_PORT` and the origin together. Use separate values and a separate Compose project for this rehearsal.

```sh
docker compose --env-file /path/to/private.env -p krikbuzz-rehearsal -f compose.release.yaml build api web
docker compose --env-file /path/to/private.env -p krikbuzz-rehearsal -f compose.release.yaml up -d --wait
docker compose --env-file /path/to/private.env -p krikbuzz-rehearsal -f compose.release.yaml ps --all
npm ci
node tests/load/release-smoke.js http://127.0.0.1:8080
```

The init service migrates and seeds before the API and workers start. It should exit successfully. The smoke test creates one synthetic fan and verifies health, static HTML, signup, login, replay and a live delivery through Nginx. Run it only against the isolated rehearsal database. The `ai` profile is off by default. Enable it only with approved provider settings and `AI_MODE=sarvam`.

## Restart and rollback rehearsal

Read `/api/matches/demo` and record `lastSeq`. Restart `simulator` with the same Compose project and rerun the smoke test. Separately request `GET /api/matches/demo/balls?since=<old-lastSeq>` and verify that the returned sequences start at the old cursor plus one and increase by one for each ball. Stop the rehearsal stack with `docker compose stop` using the same options. The data lives in its named volumes.

For a release rollback, retain the previous images and protected database backup. Reuse the existing volumes only after checking migration compatibility. Rehearse any restore into separate volumes first. The public EC2 origin, TLS termination, authorized secrets and live grading are separate release steps.

## Two API replicas

Include `-f compose.g1.yaml` after the release file on the same Compose commands. The API scales to two containers behind the single Nginx endpoint. PostgreSQL, Redis, the simulator and outbox each remain single services. Check the two API rows with `docker compose ps api`. Nginx records the upstream address in its internal access log for confirming the connection split.

Run the 50-client and failover integration suite with dedicated test PostgreSQL and Redis using `npm run test:integration -- realtime.test.js`. To rehearse replica loss with containers, use an isolated project, stop one API container, then reconnect through the same Nginx URL with the last applied sequence. Restart the stopped test container after the check.

## Wicket alerts

The current rollout supports Chromium subscriptions using the allowlisted FCM endpoint. Use an approved HTTPS origin and the user's existing VAPID configuration. Add `PUSH_VAPID_PUBLIC_KEY`, `PUSH_VAPID_PRIVATE_KEY`, and `PUSH_VAPID_SUBJECT` to the private environment file. Only the push worker receives the private key. Start the release stack with `--profile push` after approval, sign in as a fan, and enable alerts. Confirm a wicket raises one notification with the tab closed, then turn alerts off and verify a subsequent wicket is silent. Production push is disabled until credentials and the profile are provided.

## Viewer-only commentary

Set `COMMENTARY_MODE=viewer-only` for the API replicas and AI worker and configure the existing Sarvam profile. Redis shares short viewer leases across the hubs. The worker sends a recent ball to Sarvam only if it was delivered while an active lease was watching. Empty-room balls, stale queued balls and provider failures receive a persisted score update with an explicit fallback source. Innings highlights use the stored candidates without paid inference. Chat moderation and Ask still use Sarvam on demand. This mode does not satisfy the every-ball AI requirement.

Presence reduces idle requests. A WebSocket that stays connected keeps its room active, so the setting does not impose a hard spend cap. Keep the provider budget and usage monitoring separate. Existing deployments retain continuous mode unless configured explicitly.

## Sarvam budget

The release defaults to `SARVAM_BUDGET_INR=500`. API replicas and the AI worker share the lifetime budget in PostgreSQL. A smaller whole-rupee value lowers the budget, and zero blocks all requests. Apply migrations before starting the services and retain the database across releases. Keep the same value across replicas and workers.

Each request reserves for the supported model's full input context and its configured output limit. Successful responses with usage release the unused amount. Uncertain requests keep the reservation. The budget charges all input at ₹30 and output at ₹75 per million tokens for the two supported Sarvam 105B models. This accounting starts when the migration is applied. It can stop below ₹500 when the next reservation will not fit. In viewer-only mode, blocked commentary becomes a labeled score update. Ask and moderated chat report unavailability when blocked.

The ledger controls this deployment's estimated Sarvam usage under those rates. Verify current rates, taxes and fees before launch. Other callers using the key bypass this ledger. Sarvam credits are shared across an organisation and its public plans have no per-key or per-workspace budgets. A separate organisation with a limited prepaid balance provides provider-side isolation. [Sarvam billing FAQ](https://docs.sarvam.ai/api/platform/faq)
