# Krikbuzz Live

India AI Open solo full-stack build. The local foundation, PostgreSQL schema, scheduled demo fixture, and authentication API are available. A separate simulator drives the demo score and replay API.

## Setup locally

Requirements: Node.js 24 (see .nvmrc), npm, Docker Desktop or Docker Engine + Compose v2.

```bash
npm ci
cp .env.example .env
npm run dev:infra
docker compose ps
npm run db:migrate
npm run db:seed
export JWT_SECRET="$(node -p "require('node:crypto').randomBytes(32).toString('base64url')")"
npm run dev
```

Open http://localhost:5173. Express serves http://127.0.0.1:3000/api/health, and Vite proxies /api to Express. /api/ready returns 200 only when configured Postgres and Redis both respond.
If Docker is unavailable, run `npm run dev` to verify UI/API health. Readiness is expected to be 503 without configured dependencies. Existing local `.env` files may need their loopback URLs aligned with the Compose host ports, PostgreSQL `5433` and Redis `6380`.

The exported JWT secret lasts for the shell session. Use a stable, private `JWT_SECRET` across restarts and API instances when tokens must remain valid. The API requires `DATABASE_URL` and `JWT_SECRET` at startup. Admin tokens default to one hour. Fan tokens last 24 hours by default. Set `JWT_TTL` for both roles or override the fan lifetime with `FAN_JWT_TTL`.

## Authentication API

- `POST /api/auth/signup` accepts `{email,password,name}` and returns `201` with `{token,user}`. Email is trimmed and lowercased. The name is trimmed and must contain 1–80 characters. Passwords must be 8–72 UTF-8 bytes. Signup always creates a fan and returns `409` if the canonical email is already registered.
- `POST /api/auth/login` accepts `{email,password}` and returns `200` with `{token,user}`. An unknown account or incorrect password returns the same `401` response.
- Authenticated requests use `Authorization: Bearer <token>`. User responses include `id`, `email`, `name`, and `role`. The simulate endpoint rechecks the current admin role in PostgreSQL.

For admin setup, use `npm run db:seed:admin` with `ADMIN_EMAIL` and `ADMIN_PASSWORD` in the command environment or private `.env` file. See [admin provisioning](database/seeds/README.md) for rerun behavior.

```bash
npm run lint
npm test
npm run build
```

Integration tests require a separate PostgreSQL database named `krikbuzz_test`. With the default local Compose user and password, create it once and run the tests with this explicit URL.

```bash
docker compose exec postgres createdb -U krikbuzz krikbuzz_test
TEST_DATABASE_URL=postgresql://krikbuzz:localdev@127.0.0.1:5433/krikbuzz_test npm run test:integration
```

Use your local credentials if you changed the example defaults. Each test creates and cleans up its own schema inside the test database.

Stop local containers with `docker compose stop` (preserves data). Do not use `down -v` unless explicitly deleting local data.

## Documentation

- [Local release rehearsal](docs/RELEASE.md)

- [Codex development specification](KRIKBUZZ_CODEX_CONTEXT.md)
- [Persistent development instructions](AGENTS.md)
- [Architecture](ARCHITECTURE.md)
- [Progress](docs/PROGRESS.md), [Decisions](docs/DECISIONS.md), [Test report](docs/TEST_REPORT.md), [AI usage](docs/AI_USAGE.md)

Stage 1 is ready for owner review before work starts on the scoring engine.

## Follow a local demo

After migrating and seeding, run `npm run dev:sim` in a second terminal. The standalone worker opens a new cycle before its first delivery. The default interval is 2000 ms. Stop it with Ctrl+C and restart to resume from the database. Use these public reads against the local API.

```sh
curl http://127.0.0.1:3000/api/matches
curl http://127.0.0.1:3000/api/matches/demo
curl 'http://127.0.0.1:3000/api/matches/demo/balls?since=1'
```

The list wraps summaries in `matches`. The single-match endpoint returns a summary directly. A scheduled match has a null score. Save `lastSeq` and pass it as `since` to read every subsequent committed event in ascending order. The default is zero. A cursor at or above the current sequence returns an empty array. For a chase, the live snapshot can already show the second innings while the last delivery describes the end of the first.

An admin can POST an empty JSON object with a Bearer token to `/api/matches/demo/simulate` for one extra delivery. The response is the committed event. Fans receive 403 and guests receive 401. The server chooses the outcome. No external cricket service is used.

## Live delivery and recovery

Run `npm run dev:outbox` in another terminal with the API and simulator. The dispatcher publishes committed events through Redis. Guests can connect to `/ws?matchId=demo&since=0` and resume from the last applied sequence. The server sends ordered balls, then `sync_complete`, then live updates. A future cursor produces a resync error. The API can reconcile from PostgreSQL while Redis is unavailable, with readiness degraded.

For the local load check, set TEST_DATABASE_URL to the isolated test database and TEST_REDIS_URL or TEST_REDIS_SOCKET to a dedicated test Redis. Run `npm run test:load`. Set KRIKBUZZ_COMMIT to the tested SHA and KRIKBUZZ_REPORT to a new JSON file path to save the measurements. See [the guide](docs/CODEBASE_GUIDE.md) for the walkthrough.

## Predictions

A fan can POST `{innings,over,bucket,cycleId}` to `/api/matches/demo/predictions` with a Bearer token. Use the current snapshot's `predictionOver` and `cycleId`. The cycle ID is optional but protects against rollover. The buckets are `0-5`, `6-10` and `11+`. The first delivery closes the window. A full over scores 10 for an exact guess, 3 for an adjacent bucket and 0 otherwise. Partial overs are cancelled.

GET `/api/matches/demo/predictions/me` returns the current fan's own guesses. The `actualRuns` field includes extras for scored overs and is null otherwise. GET `/api/matches/demo/leaderboard` is public. A settled over with predictions triggers a WebSocket leaderboard event with a cycle and sequence checkpoint.

Choose a range in Predict and confirm it before the first delivery of the target over. The default simulator targets two seconds between balls and 2.75 seconds before a new over. The 2.75-second scheduling cap leaves room for normal timing variation below the three-second requirement. The clock runs during confirmation.

## Chat

A fan can POST `{text}` to `/api/matches/demo/chat`. A live match, Redis and configured moderation are required. The default disabled mode rejects writes with 503. To enable the provider after confirming authorization, configure AI_MODE=sarvam and supply the model and key privately on the server. See [Sarvam's API reference](https://docs.sarvam.ai/api/token-factory/chat-completions).

The sixth attempt in ten seconds returns 429 with Retry-After. Moderation rejection returns 422. GET `/api/matches/demo/chat?limit=30` returns approved messages newest first. Pass `nextBefore` as `before` for older messages. Set TEST_REDIS_URL or TEST_REDIS_SOCKET to a disposable Redis for chat integration checks.

## Ask and commentary

Authenticated fans can POST `{question}` to `/api/matches/demo/ask`. A successful response includes `answer`, `status`, `asOfSeq`, `cycleId` and `evidence`. Unsupported queries return empty evidence. With a configured and authorized provider, start `npm run dev:ai` separately to process pending commentary. Guests can retrieve lines from `/api/matches/demo/commentary?since=0` and follow `nextSince` when present. Live updates reference `ballSeq`. The default provider mode is disabled.

## Match centre and walkthrough

Open the Vite page at `http://localhost:5173` after the API, simulator and dispatcher start. The score remains visible while the socket reconnects. The feed loads 50 recent deliveries and retains up to 250. GET `/api/matches/demo/scorecard` serves current-cycle player figures. Ball history accepts an optional inclusive `until` in addition to exclusive `since`.

Run `npx playwright install chromium --only-shell` and `npm run test:e2e` for the browser checks. Set both TEST_DATABASE_URL and TEST_REDIS_URL or TEST_REDIS_SOCKET for the real API and database scenarios. See the [walkthrough](docs/DEMO.md), [codebase guide](docs/CODEBASE_GUIDE.md) and [test report](docs/TEST_REPORT.md).
