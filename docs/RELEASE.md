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

The init service migrates and seeds before the API and workers start. It should exit successfully. The smoke test creates one synthetic fan and verifies health, static HTML, signup, login, replay and a live delivery through Nginx. Run it only against the isolated rehearsal database. The `ai` profile is off by default. Select the local-model overlay for local inference, or use `AI_MODE=sarvam` with approved Sarvam settings.

## Local inference rehearsal

This overlay is for isolated testing. See the [qualification results](TEST_REPORT.md#local-inference-checks) before selecting an AI backend for live grading.

Use the [pinned Qwen3.5-0.8B Q4_0 weights](https://huggingface.co/ggml-org/Qwen3.5-0.8B-GGUF/blob/1c0b529/Qwen3.5-0.8B-Q4_0.gguf) in a file outside the repository. Verify SHA-256 `57d1997790d1744fba5b40a7317df71ea5e2acee28c47e78f0cce39c0703f8cf` and set `LOCAL_AI_WEIGHTS` to its absolute path in the private rehearsal environment. Use `-f compose.release.yaml -f compose.local-ai.yaml --profile ai` on the Compose commands above. For G1 add `-f compose.g1.yaml` before the local AI overlay. The model has no published port. It shares an internal Docker network with the API and AI worker. The model service has a `1g` memory limit, a 32 MiB prompt-cache limit and one CPU. Only the commentary worker waits for model health. The scoreboard, simulator, WebSockets and readiness operate independently.

For a model-only check, bind the same llama.cpp server to `127.0.0.1:8081` and run `node tests/load/local-ai-smoke.js`. It exercises the four adapters against synthetic input and reports provider-reported tokens and elapsed time. It does not measure delivery backlog. Before selecting local AI for live grading, confirm mixed traffic, catch-up after a restart, memory headroom and sustained commentary coverage at the configured simulator rate on the target host.

## Restart and rollback rehearsal

Read `/api/matches/demo` and record `lastSeq`. Restart `simulator` with the same Compose project and rerun the smoke test. Separately request `GET /api/matches/demo/balls?since=<old-lastSeq>` and verify that the returned sequences start at the old cursor plus one and increase by one for each ball. Stop the rehearsal stack with `docker compose stop` using the same options. The data lives in its named volumes.

For a release rollback, retain the previous images and protected database backup. Reuse the existing volumes only after checking migration compatibility. Rehearse any restore into separate volumes first. The public EC2 origin, TLS termination, authorized secrets and live grading are separate release steps.

## Two API replicas

Include `-f compose.g1.yaml` after the release file on the same Compose commands. The API scales to two containers behind the single Nginx endpoint. PostgreSQL, Redis, the simulator and outbox each remain single services. Check the two API rows with `docker compose ps api`. Nginx records the upstream address in its internal access log for confirming the connection split.

Run the 50-client and failover integration suite with dedicated test PostgreSQL and Redis using `npm run test:integration -- realtime.test.js`. To rehearse replica loss with containers, use an isolated project, stop one API container, then reconnect through the same Nginx URL with the last applied sequence. Restart the stopped test container after the check.

## Wicket alerts

The current rollout supports Chromium subscriptions using the allowlisted FCM endpoint. Use an approved HTTPS origin and the user's existing VAPID configuration. Add `PUSH_VAPID_PUBLIC_KEY`, `PUSH_VAPID_PRIVATE_KEY`, and `PUSH_VAPID_SUBJECT` to the private environment file. Only the push worker receives the private key. Start the release stack with `--profile push` after approval, sign in as a fan, and enable alerts. Confirm a wicket raises one notification with the tab closed, then turn alerts off and verify a subsequent wicket is silent. Production push is disabled until credentials and the profile are provided.
