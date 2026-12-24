# Krikbuzz Live — Codex implementation specification

**Owner:** Vivek Sarathe · India AI Open, Full Stack Developer (Build), Round 2 (solo)
**Status:** pre-implementation handoff, 23 Dec 2026 IST. No features are claimed implemented.
**Source:** existing Krikbuzz Live Excalidraw requirements and decision record (21 Dec) plus later architecture decisions in this conversation. New details below are proposed implementation defaults, not organizer wording. The official challenge brief, if supplied, overrides any conflict. Never invent an official requirement.

## 0. Instructions to Codex (read first)

This document is the project contract. Build with the owner, not as an opaque code dump. Before each milestone, inspect the real repository, read relevant sections, state the files to change, explain the problem and chosen design in plain English, and identify ambiguities. Implement one bounded milestone at a time, run genuine tests, report exact commands and outcomes, record the independent review and required PR CI for the exact head, then continue through authorized milestones under AGENTS.md. Honor narrower stop points in the current owner request. Keep changes small and meaningful. Never rewrite working modules unnecessarily. Do not silently add frameworks or change the API contract. Do not fabricate outputs, test results, AI responses, or commits. No hardcoded grader-specific answers. Use JavaScript ESM (not TypeScript), explicit SQL via `pg` (not Prisma), React + Vite (not Next.js), npm workspaces. No secrets committed. Obtain explicit owner approval for deployment, paid infrastructure, repository publication or visibility changes, credential creation, rotation, scope changes or disclosure, destructive operations, and force-pushing. Routine feature branches, commits, pushes, PRs, and gated merges in the existing private repository are authorized by AGENTS.md. The required public repo must be created after the organizer's date; development can begin locally. Keep `docs/DECISIONS.md`, `docs/PROGRESS.md`, `docs/AI_USAGE.md`, and `docs/TEST_REPORT.md` current. Each milestone should list implemented behavior, invariants, failures, test evidence, trade-offs and a five-question walkthrough check.

### 0.1 Priorities and provenance

- **Required from existing decision board:** exact endpoints and baseline contracts in §4, M1–M7 in §1, 50-client latency/replay verification, public repository/live link, grading weights. G1/G2 are good-to-have; bonus candidates are not mandatory.
- **Locked later:** JavaScript, React/Vite, Node/Express, direct PostgreSQL SQL, native ws, Redis Pub/Sub, BullMQ, Sarvam AI, asynchronous commentary batches of two, transactional outbox, evidence-backed AI, automated reliability report, Docker/AWS EC2, local-first development.
- **Proposed defaults in this handoff:** specific column types/indexes, token expiry, exact supplementary endpoints and event fields, input lengths, ranking tie-break, initial prediction window, partial-over treatment, buffering/timeouts and service limits. Confirm any organizer-specific payloads or semantics before committing; sensible defaults may be implemented if no brief contradicts them.
- **Unresolved:** original organizer's full brief/fixture/test payload schemas are not present in the available project materials; check with owner before freezing externally graded fields. Confirm actual Sarvam model/endpoint/quota/pricing from provider docs/dashboard, no guessing. Confirm GitHub account/repo visibility, deployment domain/TLS certificate, EC2 sizing and public IP on restart, allowed data retention, bonus selection. Mark these in DECISIONS.md; do not let them block local foundation.

## 1. Product, rubric, definition of success

Krikbuzz Live is an original mobile-first simulated T20 cricket match centre. A guest views scores and delivery history without login. Authenticated fans predict the next over's runs, see rankings, chat with moderation, and ask a grounded AI about the match. Admin can manually simulate. The demo is always live (no external cricket API). Delivery every <=3 seconds, target 2 seconds; each connected healthy fan receives delivery within 1 second; reconnecting fans receive every missed ball in sequence before live mode. Use an independent original UI, not an exact existing cricket site's interface.

| Module | Points | Required behavior |
|---|---:|---|
| M1 | 10 | Signup/login, fan/admin authorization, guest reads |
| M2 | 12 | Increasing seq, correct scores/overs/rates/batter/bowler stats, always-live T20 demo |
| M3 | 20 | Native WS match fan-out, <1s latency target, ordered replay, 50 clients |
| M4 | 15 | Next-over predictions, one per fan, lock at first delivery, 10/3/0 points, live rank |
| M5 | 10 | Persist approved match chat, 5 attempts per 10s per user, AI abusive content => HTTP 422 |
| M6 | 18 | One eventual AI commentary line per ball, non-blocking; grounded Ask the Match/refusal |
| M7 engineering & UX | 15 | Responsive UX, docs, commits, tests, deployment |
| Total | 100 | Core first |

Good-to-have G1: two API/WS instances with Redis Pub/Sub. G2: exactly three grounded innings-end AI highlights. Bonus up to +30: select only after core passes (PWA offline snapshot, wicket push notifications, voice Ask are candidates). Project 50%, 20-minute walkthrough 50%. Deadline per decision board: 27 Dec 2026 11:59 PM IST; public repo created after 21 Dec 12 AM; submitted live link available through 31 Jan (following year implied). Verify these against organizer instructions. Build and measure, not just describe.

## 2. Architecture and service ownership

```mermaid
flowchart LR
  B[React browser] <-->|REST / WS| N[Nginx / HTTPS]
  N <--> A[Express + ws replica A]
  N <--> A2[Express + ws replica B: G1]
  A <--> P[(PostgreSQL)]
  A2 <--> P
  S[Simulator process] --> P
  P --> O[Outbox dispatcher]
  O --> R[(Redis Pub/Sub)]
  R --> A
  R --> A2
  O --> Q[BullMQ / Redis]
  Q --> W[AI worker]
  W <--> L[Sarvam AI]
  W --> P
  A --> L
```

Modular monolith: shared code, one relational database, independently runnable entrypoints. API owns HTTP and local socket rooms; simulator owns timed delivery generation; same engine is used by admin simulate. Outbox dispatcher publishes committed rows; worker handles commentary and summaries; API runs bounded request-time moderation/Q&A. AI never owns cricket rules or scoreboard state. Postgres is authoritative; Redis is disposable for live notifications but queue/rate-limit Redis must be configured for persistence and no arbitrary eviction. Two API replicas use identical code and config; no sticky sessions required for reconnect; existing WS stays on its chosen instance. Do not run simulator per replica. Use shared DB locking even if manual simulate races with timer.

### 2.1 Repository layout (proposed)

```text
krikbuzz-live/
  AGENTS.md                      # owner instructions
  KRIKBUZZ_CODEX_CONTEXT.md       # this document
  package.json                   # private root, npm workspaces, scripts
  package-lock.json
  .gitignore .env.example
  README.md ARCHITECTURE.md
  apps/
    web/
      package.json index.html vite.config.js
      src/{main.jsx,App.jsx,api/,hooks/,components/,pages/,features/,styles/}
    api/
      package.json
      src/{server.js,app.js,config.js,db/,middleware/,modules/,realtime/,services/}
      src/modules/{auth,matches,predictions,chat,ask,health}/
      src/realtime/{hub.js,connection.js,replay.js,subscriber.js}
    worker/
      package.json
      src/{simulator.js,outbox.js,ai-worker.js,commentary.js,summary.js,reconcile.js}
  packages/
    shared/src/{schemas.js,events.js,constants.js,cricket/,predictions/,db/}
  database/{migrations/,seeds/}
  infra/nginx/
  docker-compose.yml
  docker-compose.prod.yml
  tests/{unit/,contract/,integration/,load/,fixtures/}
  docs/{DECISIONS.md,PROGRESS.md,AI_USAGE.md,TEST_REPORT.md,DEMO.md}
```

Shared code: pure cricket engine, bucket/points rules, Zod schemas, event constants, DB pool and transaction wrapper (server only export, don't import server secrets into web). API module pattern `routes.js` -> `controller.js` (HTTP mapping) -> `service.js` (rules/transactions) -> `repository.js` (SQL). Avoid needless layers if trivial. App factory accepts dependencies for tests, server entrypoint owns listen/shutdown. Workers use explicit boot scripts. JS ESM imports/exports; validate env on startup; JSDoc for important data shapes; consistent naming: SQL snake_case, JSON camelCase, contract-specific exceptions preserved.

### 2.2 Setup and configuration

Recommended modern supported Node LTS (select installed version, pin in `.nvmrc`/engines); npm workspaces `apps/*`, `packages/*`; `npm install`, commit lockfile; `npm ci` in CI. Docker Compose for local Postgres and Redis, run app processes locally with npm scripts. Suggested services: postgres, redis, api, simulator, outbox, ai-worker, web/nginx; local DB ports bind loopback, production private Docker network. No global npm install requirement. Dependencies as needed: express, pg, ws, zod, bcrypt (or compatible bcrypt implementation explicitly documented), jsonwebtoken, helmet, cors only if required, ioredis, bullmq, React, Vite, Tailwind, TanStack Query, Vitest, Supertest. Avoid introducing an ORM. Use official docs for compatibility at implementation.

Root scripts: `dev:infra`, `db:migrate`, `db:seed`, `dev:api`, `dev:sim`, `dev:outbox`, `dev:ai`, `dev:web`, `dev` (or document multiple terminals), `test`, `test:integration`, `test:contract`, `test:load`, `build`, `lint`. Provide local startup commands and health check. Seed only synthetic teams/players and permanent `demo`, idempotent seed; never reset existing live DB by default.

Environment example (placeholders only; fail-fast for required secrets):

```dotenv
NODE_ENV=development
PORT=3000
DATABASE_URL=postgresql://krikbuzz:localdev@127.0.0.1:5432/krikbuzz
REDIS_URL=redis://127.0.0.1:6379
JWT_SECRET=replace-with-long-random-secret
JWT_TTL=1h
ADMIN_EMAIL=
ADMIN_PASSWORD=
SARVAM_API_KEY=
SARVAM_MODEL=
SARVAM_BASE_URL=
AI_MODE=disabled
SIM_INTERVAL_MS=2000
SIM_SEED=12345
APP_ORIGIN=http://localhost:5173
LOG_LEVEL=info
DB_POOL_MAX=5
```

AI_MODE disabled/emulated allowed for explicit local tests only, never represent fallback as actual AI. Verify exact provider configuration; restrict network timeout, retry transient errors; no public API key. Use Vite proxy `/api` and `/ws` in dev; same-origin production. Redact secrets/password/token/chat personal content in logs. Don't place `DATABASE_URL` or API key in VITE_ vars. Production admin credentials via secure seed command, not default/public credentials; supply non-admin test user through appropriate reviewer instructions.

## 3. Data model and migration design

PostgreSQL source of truth. Write migrations with numbered immutable files, `schema_migrations` table, run once per deploy before replicas, transaction each migration where supported, advisory migration lock. Use `timestamptz` UTC, UUID generated by app via crypto.randomUUID (or supported DB default), integer counters, `text` status plus CHECK. Avoid JS precision loss: PG bigint values returned as strings; use bigint internally or safe integer conversion with `Number.isSafeInteger` at JSON boundary. The graded seq MUST be an integer JSON number; demo is far below 2^53-1, reject unsafe values. SQL queries parameterized (`$1`) and use same checked-out client for transactions. `pool.query` for independent reads; `client.query` for BEGIN/COMMIT/ROLLBACK; release in finally. Bound pool on 2GB instance per process; tune by measurement.

### 3.1 Logical schema (migration-ready specification)

Notation PK, FK, UQ, NN=not null, default noted. All required IDs and FK columns indexed where queried; PK/UQ already index, don't duplicate. Exact naming proposed. Prefer `ON DELETE RESTRICT` on durable match history; avoid destructive cascades. Explicitly verify composite FK cycle/match linkage and ownership to prevent mixing cycles.

| Table | Columns and constraints |
|---|---|
| users | id uuid PK; email text NN UQ (lowercase normalized); name text NN; password_hash text NN; role text NN default fan CHECK fan/admin; created_at timestamptz NN default now() |
| teams | id uuid PK; name text NN UQ; short_name text NN UQ |
| players | id uuid PK; team_id uuid NN FK teams; name text NN; role text NN; UQ(team_id,name) |
| matches | id text PK (`demo`); home_team_id/away_team_id uuid NN FK teams (different); current_cycle_id uuid nullable initially; last_seq bigint NN default 0 CHECK >=0; status text NN (scheduled/live/finished); updated_at timestamptz NN; FK (id,current_cycle_id) -> match_cycles(match_id,id), added after cycle table |
| match_cycles | id uuid PK; match_id text NN FK matches; cycle_no integer NN >0; status scheduled/live/completed; current_innings smallint NN CHECK 1..2; first_seq bigint NN; last_seq bigint nullable; target integer nullable; winner_team_id uuid FK teams nullable; started_at, ended_at timestamptz nullable; UQ(match_id,cycle_no); UQ(match_id,id) |
| innings | cycle_id uuid NN FK match_cycles; number smallint NN 1..2; batting_team_id/bowling_team_id uuid NN FK teams; runs int NN default 0 >=0; wickets int NN default 0 CHECK 0..10; legal_balls int NN default 0 CHECK 0..120; extras int NN default 0; striker_id, non_striker_id, bowler_id uuid FK players; next_batter_index int NN; free_hit_pending boolean NN default false (if free-hit modeled); status scheduled/live/completed; first_seq, final_seq bigint nullable; PK(cycle_id,number) |
| overs | cycle_id uuid NN; innings smallint NN; over_no smallint NN CHECK 1..20; status open/locked/completed/scored/cancelled; runs int NN default 0; legal_balls smallint NN default 0 CHECK 0..6; first_seq, final_seq bigint nullable; opens_at timestamptz NN; locked_at timestamptz nullable; actual_bucket text nullable; PK(cycle_id,innings,over_no); FK(cycle_id,innings) -> innings |
| balls | match_id text NN; seq bigint NN >0; cycle_id uuid NN; innings smallint NN; over_no smallint NN 1..20; delivery_in_over int NN >0 (counts illegal too); legal_ball_no smallint NN 0..6 (after delivery); batter_id, non_striker_id, bowler_id uuid NN FK players; bat_runs smallint NN >=0; extra_runs smallint NN >=0; extra_type text NN CHECK none/wide/no_ball/byes/leg_byes; is_legal boolean NN; is_wicket boolean NN; dismissed_batter_id uuid nullable FK players; dismissal_type text nullable; total_runs smallint NN computed/validated bat_runs+extra_runs; event_payload jsonb NN (immutable replay payload and post-ball score); committed_at timestamptz NN default clock_timestamp(); PK(match_id,seq); UQ(cycle_id,innings,over_no,delivery_in_over); FK(match_id,cycle_id)->match_cycles(match_id,id); FK(cycle_id,innings,over_no)->overs |
| player_stats | cycle_id uuid NN; innings smallint NN; player_id uuid NN FK players; bat_runs, balls_faced, fours, sixes, wickets, bowling_legal_balls, runs_conceded, dots int NN default 0 CHECK >=0; is_out bool NN default false; PK(cycle_id,innings,player_id); FK(cycle_id,innings)->innings |
| predictions | id uuid PK; user_id uuid NN FK users; cycle_id uuid NN; innings,over_no smallint NN; bucket text NN CHECK 0-5/6-10/11+; points smallint nullable CHECK 0/3/10; status pending/scored/cancelled; created_at NN default now(); scored_at nullable; UQ(user_id,cycle_id,innings,over_no); FK(cycle_id,innings,over_no)->overs |
| chat_messages | id uuid PK; match_id text NN FK matches; cycle_id uuid NN; user_id uuid NN FK users; text text NN (approved only); created_at timestamptz NN; FK(match_id,cycle_id)->match_cycles(match_id,id) |
| ball_commentary | match_id text, seq bigint; text text NN; source text NN CHECK ai/fallback; model text nullable; created_at/updated_at timestamptz NN; PK(match_id,seq); FK(match_id,seq)->balls |
| innings_summaries | cycle_id uuid, innings smallint; final_seq bigint NN; highlights jsonb NN array length 3; source ai/fallback; model text nullable; created_at timestamptz NN; PK(cycle_id,innings); FK(cycle_id,innings)->innings |
| outbox_events | id uuid PK; match_id text NN FK matches; event_type text NN; dedupe_key text NN UQ; payload jsonb NN; created_at timestamptz NN; available_at timestamptz NN default now(); attempts int NN default 0; published_at timestamptz nullable; lease_until timestamptz nullable; lease_token uuid nullable; last_error text nullable |

Additional indexes: balls(cycle_id,innings,seq); balls(cycle_id,innings,over_no); predictions(cycle_id,user_id); chat_messages(match_id,created_at,id); outbox partial `(available_at,created_at) WHERE published_at IS NULL`; match_cycles(match_id,cycle_no DESC) covered by unique; user email UNIQUE. If optional stats queries justify indexes measure using EXPLAIN. Prefer aggregate leaderboard from predictions, no redundant points table until profiling. Correct scores are projections of balls; verify rebuilding via pure engine. Store current snapshot in innings, player_stats, matches pointer. Replay event_payload is post-ball snapshot at that event, NOT computed from current state.

### 3.2 Consistency/locking invariants

- `matches.last_seq` increases by exactly one per committed ball, including wide/no-ball, never reset on cycle completion. Allocate under `SELECT ... FOR UPDATE` on match row, not database global sequence (which can gap on rollback). Rollback leaves last_seq unchanged.
- Every write affecting current match/over uses lock order match -> cycle/innings -> over -> predictions/stats to avoid deadlocks; never perform network/AI calls inside score or prediction transactions. Serialize manual and timer via same engine; record source in event if helpful.
- Ball insert, innings/player stat update, over state changes, scoring predictions, cycle pointer update if needed and outbox insertion commit together. No publish before commit. If any fails, rollback everything. A separate transaction for cycle creation/opening is fine and must also lock match; snapshots must reflect a coherent state. Expose active cycleId on every event and prediction response.
- First ball of each over (even illegal) locks prediction window; submission holds same match/over lock and rechecks active cycle and status. Prevent stale submissions across cycle rollover using expected `cycleId` if client provides; if organizer omits it, resolve current cycle within lock and document ambiguity. Use UQ as final defense, translate SQLSTATE 23505 into 409.
- No future fixture row becomes visible to Ask/replay. Keep simulator fixtures in private worker code; only committed balls are authoritative. Do not expose fixture files from web or API.
- Keep durable ball history until judging ends; if retention needed, design archival with explicit replay semantics and organizer approval, never silently remove missed data.

## 4. REST and WebSocket interface

**Exact minimum paths from decision record** (do not rename/remove; add fields only compatibly). `Content-Type: application/json`; JWT `Authorization: Bearer <token>` for writes. Public health and score reads. Match ID path string `demo` valid. Route inputs validated by shared Zod; cap body size e.g. 16KB, sanitize rendered output using React normal text. Error format proposed `{error:{code,message}}`; don't leak stack, SQL, tokens. 400 malformed input, 401 absent/invalid/expired auth, 403 forbidden role, 404 no match, 409 duplicate/closed window, 422 abusive chat, 429 rate limit (Retry-After), 503 dependency down. Use exact rubric codes when specified.

| Method/path | Auth | Request / minimum response |
|---|---|---|
| GET /api/health | public | EXACT `{ "status":"ok" }` when healthy; separate /api/ready for readiness if needed |
| POST /api/auth/signup | public | `{email,password,name}` -> `{token,user}` (201 proposed) |
| POST /api/auth/login | public | `{email,password}` -> `{token,user}` (200) |
| GET /api/matches | public | Proposed `{matches:[{id,status,teams,cycleId,lastSeq,score}]}`; verify organizer shape |
| GET /api/matches/:id/balls?since=<seq> | public | `{balls:[...]}` sorted ascending exclusive since; must return all missed balls or explicit supported pagination with no silently truncated results |
| POST /api/matches/:id/predictions | fan | `{innings,over,bucket}` (+ optional cycleId) -> created prediction, 201 proposed |
| GET /api/matches/:id/leaderboard | public | proposed `{cycleId,leaderboard:[{rank,userId,name,points,predictionCount}]}` |
| POST /api/matches/:id/chat | fan | `{text}` -> approved persisted message, 201 proposed; 422 abuse |
| POST /api/matches/:id/ask | fan proposed | `{question}` -> `{answer:"..."}` plus evidence/status |
| POST /api/matches/:id/simulate | admin only | proposed empty JSON body -> committed ball 200; use same scoring engine |
| WS /ws?matchId=<id>&since=<seq> | public read | ball event `{type:"ball",seq:integer,...}`; replay then live |

Supplementary proposed read endpoints: `GET /api/matches/:id` (consistent snapshot), `GET /api/matches/:id/chat?before=...&limit=30`, `GET /api/matches/:id/predictions/me` (auth), `GET /api/matches/:id/scorecard`, `GET /api/matches/:id/summaries`. Can combine into snapshot for efficiency. Use read-only repeatable-read snapshot transaction for related REST rows so score, ball feed, lastSeq and current cycle correspond to same checkpoint. GET balls since default 0; use bounded internal fetch batches but preserve external contract; optional `limit`/`until`/`nextSince` only if documented; internal replay keyset paging. Query since nonnegative safe integer; reject future since on WS with explicit error/resync (never silently clamp). For chat use stable composite created_at/id paging. Public leaderboard expose public name only, not email.

### 4.1 Example shapes (proposed extensions, keep required fields)

```json
{"token":"<jwt>","user":{"id":"uuid","email":"fan@example.com","name":"Fan","role":"fan"}}
```

```json
{"type":"ball","matchId":"demo","seq":109,"cycleId":"uuid","innings":1,"over":8,"deliveryInOver":3,"legalBallInOver":2,"isLegal":true,"batRuns":4,"extraRuns":0,"extraType":"none","totalRuns":4,"isWicket":false,"batterId":"uuid","bowlerId":"uuid","score":{"runs":84,"wickets":2,"legalBalls":44,"overs":"7.2","runRate":11.45,"target":null},"committedAt":"2026-12-23T10:00:00.000Z","commentary":null}
```

Overs label uses completedOvers.remainder; 7.2 is a string, not 7.2 decimal overs. Over field 1-based for prediction, display 7.2 after two legal balls in 8th over. Ball example score/event values illustrative, not official fixture. Store immutable event with post-ball score, optional stats deltas/scorecard snapshot, later commentary separately. At innings/cycle transitions include completed status and next snapshot event so UI never applies wrong cycle. Keep `seq` reserved for BALL stream; non-ball events use `eventId`, cycleId and when relevant `ballSeq`/`asOfSeq` (don't advance lastSeq): `commentary`, `leaderboard`, `chat`, `innings_summary`, `match_state`, `sync_complete {lastSeq}`, `error`. Additional events might arrive before corresponding ball; client merge by ID/seq, fetch REST after reconnect for non-ball history. `committedAt` approximation measured near commit; report timing method. Outbox envelope internal `{eventId,type,matchId,cycleId,payload}`; Redis channel `krikbuzz:match:<id>` (or shared channel with matchId validation). Never send tokens in WS URL, use HTTP for protected actions.

## 5. M1 — Auth & authorization

Signup normalize email trim/lowercase, validate email and name 1..80, password proposed 8..72 UTF-8 bytes (bcrypt limit), no role escalation; explicitly assign fan, ignore/reject requested role (never accept admin). Hash bcrypt work factor 12 proposed, benchmark on EC2; async bcrypt not synchronous. Unique normalized email DB constraint. Login generic invalid credentials 401; sign JWT with random >=256-bit secret, HS256 allowlist, issuer/audience if used, 1h expiry. Token claims sub; role in response/UI, fetch current user/role on protected operation to avoid stale admin privilege. Never respond password_hash. Auth middleware parse exact Bearer, verify signature/exp, fetch user; requireRole('admin') for simulate, fan participation policy (admin not automatically fan unless clarified). Store token in memory or sessionStorage with explicit XSS trade-off; no untrusted HTML, CSP, HTTPS, logout clears token. No refresh token scope creep. Rate-limit auth (proposed) and moderation/ask separately. Seed admin via environment and dedicated command; never grant through signup. Test signup/login, duplicate race, malformed, wrong password, role spoof, expired/tampered token, guest reads, fan/admin simulate (403/200), no fields leaked.

## 6. M2 — Simulator and cricket engine

T20 two innings, 20 overs (120 legal balls each), 10 wickets max, second innings stops as soon as score >= first innings runs+1; tie if both finish equal, otherwise winning team. Synthetic squads each 11 players, batting order, bowler rotation with no consecutive overs and <=4 overs per bowler if possible. Deterministic fixture/seeded PRNG for repeatable tests; production varying seed persisted per cycle or choose outcomes based on persisted seq/state so restart not corrupt state. Suggested limited legal outcomes: dot, 1, 2, 3, 4, 6, wicket, wide (+1), no-ball (+1 plus optional bat runs). Clearly document simplified cricket scope; no invented rare rules. For fair legal rules, no-ball free hit if enabled (persist `free_hit_pending`, disallow ordinary wicket next legal ball; wides keep pending); otherwise omit no-ball dismissals and explicitly document simplification, confirm rubric. Ordinary wicket is bowled/caught on legal ball only for v1, no run-out complexity unless required. Strike changes on odd batter/running runs and at end of over, not merely odd penalty extras; swap twice when odd run on last legal ball. New batter replaces dismissed striker before end-over swap. Start with simple bowler-attributed dismissals; wide/no-ball do not consume legal ball, bowler conceded includes bat runs + wides/no-balls, excludes byes/leg-byes. Batter balls faced: legal balls plus no-ball if faced under scoring conventions, wides excluded; choose consistently and test exact organizer expectations. Every delivery increments seq and delivery_in_over; legal count only legal delivery. `runs=batRuns+extraRuns`, `CRR=legalBalls>0 ? 6*runs/legalBalls : 0`, `strikeRate=ballsFaced?100*batRuns/ballsFaced:0`, `economy=bowlerLegalBalls?6*conceded/bowlerLegalBalls:0`. RRR if target set: `6*max(0,target-runs)/remainingLegalBalls` if >0 else null/finished. Round for display only. Test example 4, wide(+1), single => score 6/0, legal 2, overs 0.2, seq 3.

### 6.1 Advance transaction pseudocode

```text
BEGIN; lock matches row FOR UPDATE
load active cycle/innings/current over + players, stats and persisted state
if match/cycle ended: create next cycle with stable match ID (new UUID), preserve last_seq
if first delivery of over: lock window (same row used by prediction endpoint)
choose valid outcome via pure engine; calculate next state, seq=last_seq+1
INSERT balls including immutable event payload with post-ball score
UPDATE innings, player_stats, overs, matches.last_seq
if over finished or innings ended: finalize over and score/cancel predictions atomically
if innings ended: mark final_seq/status, set target / result, schedule summary outbox job
open next over/innings prediction window as appropriate; update pointers safely
INSERT outbox ball event + any dependent leaderboard/state/job requests with unique keys
COMMIT; dispatcher handles Redis/BullMQ, no external calls in transaction
```

Single simulator process loops using `await tick(); setTimeout(next,...);` not overlapping setInterval; use monotonic scheduler with target 2s, no catch-up burst after outage. Timer should respect initial/post-innings window policy; maintain <=3s between deliveries where feasible. On restart resume DB state; no reset/double generators. Optional Postgres session advisory lock held by simulator connection to avoid accidental duplicate workers; manual endpoint still uses transaction. Error log/retry with capped backoff, health report stale if no deliveries. Admin simulation advances one by same transaction (no arbitrary fabricated score unless rubric specifies supplied ball payload). Test 120 legal balls, 10 wickets, chase ends early, innings 2, tie, cycle rolls and lastSeq continuous, concurrent admin/timer, fault injected rollback, bowler stats, legal counters and run rates. Snapshot reads indexed O(1) relative to ball history.

## 7. M3 — Native WebSocket replay (critical)

Server `ws` attached to HTTP upgrade only `/ws`; validate origin where applicable, matchId and since, reject invalid/oversized messages; no arbitrary client publish. Map matchId -> Set(connection). Connection state `REPLAYING`/`LIVE`/`CLOSED`, `lastSentSeq`, bounded `Map<seq,event>`, per-connection serialized pump, no direct competing writes. Server sends JSON in order, `ws.send` within one per-connection queue; client tracks *last processed* seq, not highest received. Heartbeat ping/pong every ~25s, terminate dead sockets; `bufferedAmount` cap proposed 1 MiB and buffered replay event cap 1000; disconnect slow client (1013) and recover via replay; never skip silently. Remove on close/error, cancel timers.

### 7.1 Race-free replay algorithm

1. Register socket in match room as REPLAYING **before** awaiting DB checkpoint. Subscriber already active. Initialize lastSentSeq=since. All incoming committed ball messages are buffered by seq, not sent directly.
2. Read checkpoint C = current matches.last_seq. If since > C, send explicit resync error and close. Read committed balls `(since,C] ORDER BY seq ASC` in keyset batches, e.g. 250, validating each seq exactly previous+1; send persisted event, advance lastSentSeq only after queued successfully. If inconsistent, fail closed and report.
3. Drain buffered arrivals: drop <= lastSentSeq; read next contiguous seq from buffer, send in order. If buffer minimum > lastSentSeq+1, query DB gap to min-1 and merge (including any interleaving events); never transmit high seq first. Query current DB checkpoint at end even if buffer empty (detect missed Redis). Continue until no missing committed data. Use serialized asynchronous pump with a synchronous final check of buffer and state transition (no await between checking no pending and setting LIVE), send sync_complete with lastSeq then process new events through same pump. During any awaited DB read, listener only enqueues.
4. LIVE: on Redis ball event enqueue; single pump ignores duplicates, fills any gaps from DB then emits contiguous sequence. Each instance periodically reconciles active match last_seq (~500ms proposed; batch per match, not per client) and after Redis subscriber reconnect, fetch missing DB events to room, even if no subsequent pubsub event happens. Avoid duplicate DB reads via match-wide cache/reconciler; maintain per-socket cursor. Redis subscribe readiness before marking API ready. If DB inaccessible, mark degraded/close rather than fabricate live status.
5. Client: initial consistent REST snapshot including score and lastSeq, connect from that seq. On message seq <= lastSeq ignore; seq==lastSeq+1 apply immutable payload then persist cursor; seq>lastSeq+1 stop applying, reconnect from cursor or GET replay; never jump. New cycle resets visible score/leaderboard only when cycleId changes, not cursor. Refresh non-ball data after sync; merge commentary by matchId+ballSeq even if late. Retry with exponential 250ms..10s and jitter; mark RECONNECTING/OFFLINE, keep last score marked stale. Single managed hook, cleanup old socket on unmount/match change.

Example: lastSeq 104, C=108, concurrent 109 arrives during replay; send 105,106,107,108,109, no duplicates/gaps. DB is truth if pubsub missing. No exactly-once guarantee across networks; guarantee ordered application via idempotent sequence and durable replay, at-least-once transport. Latency measurement from commit timestamp to client receive; test on deployed URL with server/client clocks aligned or report RTT/clock uncertainty. 50 clients each within 1 second per ball is required target, not merely p95. Record all misses/high tail; fail if any >1000ms on healthy clients during test window. No claims about 100k supported without load testing.

### 7.2 Transactional outbox (winning differentiator)

DB transaction inserts ball and outbox row with dedupe key `ball:demo:109`; also durable AI job requests (`commentary:demo:109`, summary key) and nonball event rows as needed. Dispatcher polls pending rows ordered by available_at/created_at ~100ms proposed, claims `FOR UPDATE SKIP LOCKED` with lease token/expiry in short transaction, commit, do Redis publish/queue add outside lock, mark published with matching lease in new transaction. Lease expired -> retry. On failure attempts++, exponential backoff bounded, log/alert if repeated; keep pending rows (do not discard). Crash after publish before mark => duplicate possible; dedupe on consumer seq/eventId. Crash before publish => durable pending. Redis PUBLISH success does NOT prove all fans received; periodic DB reconciliation closes last-message loss and subscriber gap. Publish ball independently of AI job; if Redis unavailable no fake sends; recovery by DB. Claim/send order may vary with retries, but hub guarantees ordered ball delivery. BullMQ unique job IDs (no colon if library forbids, use stable safe IDs), durable producer retry and idempotent DB effects. Don't rely on job ID after cleanup as sole dedupe. Include test failpoints after DB commit / after publish / worker kill, verify replay and no duplicate application.

## 8. M4 — Prediction and leaderboard

Predict 1-based future over with bucket exactly `0-5`, `6-10`, `11+` (if official enum differs map at API boundary). One per user/cycle/innings/over, no edits. Next over opens during current over (roughly >=12s normal); first over in first and second innings default open as soon as inning is scheduled, with short pre-play window ~2 seconds so cadence holds; preferable preannounce during previous cycle/innings if supported, but confirm user/organizer window tradeoff. No prediction for nonexistent over/ended inning; expose only currently open next-over, first over when pending. At very first delivery, wide/no-ball included, transition OPEN->LOCKED under same lock. Once six legal balls, COMPLETED->SCORED. Over runs includes extras. Proposed policy: final partial over ending innings is cancelled (no points, clearly display) rather than pretend six balls; confirm organizer expected treatment. Pending future overs cancel on innings end. All scoring deterministic inside transaction:

| predicted / actual | 0–5 | 6–10 | 11+ |
|--|--:|--:|--:|
| 0–5 | 10 | 3 | 0 |
| 6–10 | 3 | 10 | 3 |
| 11+ | 0 | 3 | 10 |

Bucket index 0,1,2; diff 0=>10, 1=>3, else 0. `UPDATE predictions SET points=...,status='scored' WHERE status='pending' AND ...`; idempotent, no additive balance. Query leaderboard `SUM(points)` group user for current cycle, rank descending points, tied rank via DENSE_RANK proposed, deterministic display secondary user ID/name; exclude cancelled, expose pending status to owner. Broadcast leaderboard invalidation/versioned snapshot via outbox after score, users refresh on reconnect. Public ranks contain no email. Race test coordinated with real PG transactions: exactly either prediction commits before first ball (valid) or gets 409 after; two same fan simultaneous one wins. Boundaries 5/6/10/11, all nine matrix cases, retries, wide-first, final partial, new innings/cycle scoping, stale cycle ID, guests 401.

## 9. M5 — Chat and shared rate limiting

Authenticate fan, validate trimmed text 1..300 chars proposed, reject control characters/body abuse; no HTML rendering or executable text. Rate-limit per USER globally across replicas (not per socket or IP), 5 attempts per sliding 10s. Atomic Redis Lua using Redis TIME (ms; shared time), sorted set key `chat:rate:<userId>`, unique request ID member, score time; prune <= now-10000, count, if >=5 return retryAfter from oldest else ZADD and PEXPIRE ~11000. Count admitted attempts even if moderation later rejects. Redis outage fail closed for chat writes, do not affect score. AI moderation structured allow/block response, no chain of thought or user-controlled system instructions, treat chat as data; distinguish abusive harassment/hate/threats vs normal cricket criticism. Use timeouts ~3s proposed; malformed output/provider failure =>503, not unmoderated approval. Abuse =>422; never persist/broadcast raw abusive message. On allow, transaction insert approved chat & outbox; match-specific fan-out; render escaped text, persist history and stable pagination; client dedupe chat id. Test 6th within 10s, boundary at exactly 10s, concurrent attempts across A/B, approved persists restart, abuse never broadcasts, normal cricket criticism allowed, provider timeout/malformed, rate limit provider protection. Use mocked provider in tests tagged mock, plus one real provider demo with harmless test content.

## 10. M6 — Grounded AI (18 points; evidence is differentiator)

Sarvam AI adapter with `moderate`, `planQuestion`, `generateCommentary`, `selectHighlights` functions; verify real provider endpoint/schema/key/model/quota via official provider, keep model configurable. Structured JSON schema using Zod; reject extra unknown plan keys, cap lengths, model timeout, bounded retries (e.g. 3 transient retries exponential+jitter, respect Retry-After), no retry on invalid credentials. AI use ledger: counts/rate/errors/tokens if provider returns, no PII logs. No fake AI. Never block scoreboard or hold DB transaction during external call.

### 10.1 Commentary batch-of-two

Every committed delivery gets durable commentary job request. Worker groups up to two from same match/cycle, max wait ~2.5s (flush partial at inning end/timeout) so odd final ball never starves. Implementation options: durable pending rows claim via DB and BullMQ batch job with stable range ID, or BullMQ job triggers collector querying missing commentary in bounded ordered groups. Choose and document one; robust default: persist `commentary_pending` implicitly as balls lacking ai result, durable outbox triggers a match/cycle drain job with deterministic unique trigger ID; drain reads earliest missing rows, only one per cycle via worker concurrency/lease, max wait for partner, restart reconciliation re-enqueues missing rows. Don't keep sole work state in RAM. Each ball gets exactly one persisted AI result keyed `(match_id,seq)`, conditional upsert replaces fallback only with validated AI, duplicate jobs harmless. Persist with outbox commentary event. Can display deterministic template immediately (`4 runs from <batter>` etc.) marked pending/fallback; not AI compliance. Provide only committed structured facts for the two balls (seq, legal, runs, extras, batter/bowler, dismissal, correct post score), no fictional shots, stadium, speed, weather, emotions. Request output `[ {seq, templateId, ...} ]` or constrained one-line text; verify exact required seq set, line length, no invented numbers/players. Strong grounding default: AI chooses allowed descriptive phrase/template by seq, backend fills verified values; if output free text, constrain facts and fallback on unsupported claims, don't claim perfect hallucination detection. Persist model/source timestamp. Client joins by seq on late result; AI job delays never delay ball fan-out. Reconcile missing AI after restart, bound backlog and provider concurrency, distinguish fallback vs AI. Test delayed AI, invalid seq, wrong/extra field, provider failure, retries/duplicate and odd tail.

Capacity warning: at 2 seconds/ball ~43,200 balls/day and ~21,600 two-ball requests/day plus chat/ask/summaries; through Jan 31 roughly 40 days (~864k commentary requests if uninterrupted). Actual delivery count/cost varies. **Do not** assume Sarvam free quota can cover this. Verify limits/pricing and budget through judging period, measure token usage and rate, consider approved sustainable cadence within <=3s and strict compact prompts. If quota insufficient ask owner before production; fallback preserves correctness but is a degraded feature, not meeting every-ball AI requirement. No provider keys in repo/screenshots.

### 10.2 Ask the Match: controlled analytics, never raw LLM SQL

HTTP question length 1..300 proposed, auth/rate limit (e.g. 10 per minute), match/cycle scope from URL/server. Capture `asOfSeq` and active cycle atomically from match at request start; close read transaction BEFORE model call, pin subsequent read filters to cycle and seq. To avoid mixing future materialized stats, query immutable balls with `seq <= asOfSeq` for all time-sensitive metrics, reconstruct score/innings state as of same checkpoint from event_payload, not current stats. No access to future fixture, users/passwords, arbitrary tables, cross-match or private data. Prompt includes allowed plan schema and public participant names/IDs as needed, user question is untrusted. Planner only emits JSON (not SQL); strict allowlist, validate type/metric/groupBy/filter combos, cap result/scan/statement_timeout, parameterize all values; SQL identifiers are selected by static dictionary, not interpolated user/model strings. Read-only DB user/transaction if feasible. Never execute code, SQL fragments, or arbitrary tools from model.

Proposed plan union:

```json
{"tool":"queryMatchStats","metric":"batter_runs","groupBy":"batter","filters":{"innings":1,"overFrom":5,"overTo":10},"sort":"desc","limit":5}
```

- `getMatchState {innings?}`: score, wickets, legal balls, overs, current rate, target/result, asOfSeq.
- `queryMatchStats {metric,groupBy,filters,sort,limit}` allowed metrics `batter_runs`, `balls_faced`, `fours`, `sixes`, `bowler_wickets`, `bowler_runs_conceded`, `bowler_legal_balls`, `over_runs`, `extras`, `total_runs`, `wickets`, `run_rate`, `strike_rate`, `economy`; allowed group by `batter`, `bowler`, `over`, `innings`, `none` with compatibility matrix; numeric over range 1..20, innings 1/2; optional known playerId only in scope; max limit 10, stable tie ordering; no arbitrary filter expressions. Implement a small known subset first, declare unsupported rather than fake support.
- `getDeliveries {innings?,over?,fromSeq?,toSeq?,limit<=20}`: verified ball facts capped. `unsupported {reason}` for unknown/ambiguous/private/future questions; ask clarification when needed.

Backend execute deterministic aggregates, calculate rates safely, render verified numeric answer from templates. AI can classify question/choose tool and verbal framing; never let model change computed numeric values. Return evidence, answer string unchanged contract:

```json
{"answer":"A. Patel scored 24 runs in overs 5–10 of innings 1 (joint top scorer: B. Singh also 24).","status":"answered","asOfSeq":109,"cycleId":"uuid","evidence":[{"metric":"batter_runs","innings":1,"overFrom":5,"overTo":10,"value":24,"playerId":"uuid","sourceSeqs":[61,64,71]}]}
```

Evidence illustrative only: real evidence includes actual relevant seq IDs/ranges/verified aggregate source, never unrelated/fabricated samples. Tie handling: if rank=top, fetch all tied within bound and disclose truncation. Unsupported: `{answer:"I don't have enough recorded match data to answer that.",status:"unsupported",asOfSeq:...,evidence:[]}` (200), provider outage 503 or explicitly labelled deterministic supported fallback if organizer permits. Test seeded known numbers, tied scorers, unsupported weather/private/future, injection requesting admin SQL, unknown metrics/groupings, bounds, changing match while LLM plans, source seq <= checkpoint, no numeric mismatch. Demonstrate real AI question planning and actual DB evidence.

## 11. M7 — Frontend quality

React/Vite, JS JSX, Tailwind responsive original identity. One socket hook/provider per watched match, TanStack Query REST cache, merge event reducer by seq, separate normalized state keyed by cycleId/matchId, no duplicate sockets on component rerender or StrictMode; cleanup on unmount. Mobile (360–430px) score-first view: top match selection/header, compact score and innings/overs/RRR/CRR, connection state text, tabs or sections Feed / Scorecard / Predict / Chat / Ask, prediction card window + bucket buttons + result and leaderboard; desktop responsive columns (score + feed, side panels). Real match names/score as mock only in isolated fixtures, no fake live placeholders. Score remains visible with stale label on disconnect. Loading/skeleton, empty states, submit pending/errors and retry; no hardcoded login. Guest reads and auth prompt for writes; role guard server; admin button only when role admin. Use semantic HTML, visible focus, accessible labels, contrast, reduced-motion, no information solely by color, restrained aria-live score (avoid each feed announcement overwhelming screen readers). Score numerals tabular, short text, consistent spacing/button hierarchy. Feed newest first UI while reducer applies ascending; key by match/seq; bound rendered list e.g. 100, load older pages, don't discard replay cursor. Commentary placeholder explicitly pending; AI evidence expandable; moderation refusal helpful; leaderboard refresh after score; reconnect sync non-ball history, not only balls. Test at mobile, tablet, desktop, keyboard-only, incognito, offline throttled, empty/loading/error states, cycle transitions, authentication errors. Do not spend days polishing before core reliable.

## 12. G1 / G2 and optional bonus

**G1** deploy two identical API/WS containers behind Nginx upstream round-robin, shared Postgres and Redis, one simulator. Each subscriber has own connection (Redis subscriber cannot be used for typical commands). `GET /api/ready` readiness internal; instance label can be returned on internal/debug endpoint or header for test, not required health payload. Test 25+25 clients explicitly directly or via observed replica IDs, identical seq, stop A (fans reconnect to B using cursor), Redis subscriber disconnect and recovery including last-event loss, no duplicate simulator.

**G2** when inning completes write summary outbox job with cycle+innings+finalSeq; compute candidates from same M6 stat engine filtering seq <= finalSeq (top scorer, leading wicket taker, biggest over, milestones, chase/innings total where applicable). AI chooses exactly three distinct candidate IDs; validate, backend renders numbers, persist unique cycle/innings result and outbox; fallback three factual highlights explicitly marked fallback on degraded provider. If too few candidates, select meaningful known facts such as total/overs/wickets; no fabricated records. Ensure next innings can start immediately; summary is async, survives reconnect via REST. Test exactly 3, correct data/seq, ties, async new innings, retries idempotent.

**Bonus (not locked)** after required modules pass and time permits: PWA offline last verified snapshot marked stale; optional wicket web push permission/opt-out dedupe; optional speech-to-text using existing Ask endpoint with text fallback. Never claim supported where browsers deny permissions; no gambling/money in predictions. Prioritize reliability report/evidence/outbox before flashy extras.

## 13. Deployment and operations (only after local vertical slice)

AWS EC2 `krikbuzz-server-1`, Ubuntu 24.04, Mumbai, ~2 GiB RAM/30 GB root disk observed; instance stopped by owner. Do not start it or incur charges without asking. Public IP may change on start; verify actual instance details and DNS. No creds in this document. SSH restricted to owner IP / authorized EC2 Instance Connect prefix list, HTTPS/HTTP only public, never expose PG/Redis/admin/internal API replica ports. Use Docker Compose production; Nginx serves Vite built static assets with SPA fallback, proxies `/api`, `/ws` (HTTP/1.1 Upgrade/Connection, idle timeout greater than ping), TLS with actual user-owned domain/cert via approved method; redirect HTTP to HTTPS once valid. Browser WSS on HTTPS. Use secrets via server `.env` with 0600; Docker images multistage, non-root where possible, pin supported versions, restart policies, healthcheck, bounded logs, graceful SIGTERM (stop accepting, drain sockets, close Redis/PG). PostgreSQL/Redis volumes persistent; Redis AOF/noeviction for BullMQ, configure memory carefully; max DB pools across processes <= server capacity. 2GB host may be too tight for replicas/AI and builds; build images off-host or resize with owner approval after monitoring; optional swap is emergency not RAM replacement. CPU/RAM/disk/DB connections/queue lag/outbox age/event loop/backpressure metrics; use log rotation. DB backups `pg_dump` to protected storage, test restore elsewhere, retain history and budget; don't wipe volumes on deploy. Automated CI runs lint/build/test and integration with actual DB/Redis; deploy approved commit, migration once, restart, smoke. Never auto-deploy secrets or unsafe latest changes. Keep live through required date, verify cost/quota monitoring and uptime; confirm deadline/time zone.

## 14. Verification matrix (build actual tests, record results)

| ID | Type | Test / pass criterion |
|---|---|---|
| F01 | smoke | fresh clone + documented commands start dev, health exactly ok, DB migration/seed repeat safe |
| A01-05 | contract/integration | signup, login, duplicate race, invalid/tampered token, non-admin 403 vs admin success |
| C01 | unit | 4 + wide + 1 = 6/0, 0.2, seq 3 |
| C02 | unit | 6 legal balls regardless of extras, strike rotation, wicket and correct batter/bowler stats |
| C03 | integration | all-out / 120 legal / chase / tie / cycle rollover / restart monotonic seq |
| C04 | fault | fail after ball insert, assert NO committed ball/score/outbox change |
| W01 | integration | 50 WS clients, all receive identical contiguous seq, healthy per-ball max <=1s target |
| W02 | integration | disconnect at N, generate k, reconnect since N, every N+1..N+k once in order |
| W03 | fault | publish N+k+1 while DB replay blocked, buffer then ordered drain |
| W04 | integration | duplicate/out-of-order/gap events, future cursor/invalid, slow client cap, heartbeat |
| W05 | fault | commit then crash before publish; dispatcher restart; post-publish crash duplicate dedup |
| W06 | G1 | 25+25 across instances, kill one, Redis disconnect including missing last event, replay recovers |
| P01 | unit | all 9 prediction/actual points + bucket edge values |
| P02 | integration | two concurrent predictions one accepted, simulator lock race, wide-first locks |
| P03 | integration | retry scoring no extra points, ties, partial cancel, cycle isolation, leaderboard live |
| H01 | integration | six chat attempts in 10s => sixth 429; cross-instance and timestamp boundary |
| H02 | contract | abuse 422 never persisted/broadcast; approval persists; timeout/malformed=>503 |
| I01 | integration | delayed/failed AI no score latency; 2-ball batches + odd tail; seq validated; one persisted AI per delivery |
| I02 | unit/integration | known stats, tie, unsupported/injection, invalid metric/filters, pinned as-of, evidence accurate |
| I03 | G2 | 3 verified highlights, retries, new inning while worker busy, persistence |
| U01 | manual | mobile/desktop, keyboard/accessibility, offline/reconnect, pending/error/empty, guest/admin |
| D01 | deployed | live incognito, HTTPS/WSS, health, no secrets, restart and smoke, actual AI key/real successful request |

Use Vitest pure tests, Supertest app factory contract, real isolated Postgres and Redis integration DB (NEVER run destructive fixtures against production), seeded fixture with independently calculated expected values; mock AI for deterministic cases, actual provider smoke separately. Faults via dependency injection, controlled barriers, stopping services, NOT by hardcoding result paths. `npm run test:load -- --url ... --clients 50 --duration 60` proposed custom Node ws harness: independently track per client expected contiguous seq, sent/received timestamps, duplicate raw frames vs duplicate applied, gaps, reconnect time, server errors. Coordinate start at common snapshot (avoid counting historical replay latency against new-live SLA); capture authoritative committed seq start/end, compare each client on healthy interval, max/p50/p95/p99 and number >1s, loss and duplicate counts, disconnect recovery duration. Clock skew disclosure for timestamp measurement. Save machine-readable JSON + Markdown with actual date, git commit, URL, replica count, client count, duration, measured metrics, failed cases. Do not fabricate numbers; report not run vs pass/fail, distinguish local from production. Capture service health and queue lag. Make load test non-destructive and bounded, explicit permission for production. Automated report (winning differentiator) reusable and visible in docs.

## 15. Milestone execution plan / owner learning checkpoints

Time remaining is tight; implement working slices, not giant scaffolding. Proposed order Dec 23 foundation+M1/M2, Dec 24 M3/outbox+early deploy if approved, Dec 25 M4/M5, Dec 26 M6/M7/G1/G2 as feasible, Dec 27 tests, UI, walkthrough and submission buffer. Adjust based on actual time and owner availability; deadline priority mandatory core. For every milestone explain unfamiliar concepts BEFORE adding complexity. Continue to the next authorized milestone after independent review and required PR CI pass. Explicit owner stop points still apply.

| Stage | Scope | Completion gate |
|---|---|---|
| 0 | inspect repo; local init; npm workspaces; React/Vite/Express health; compose DB/Redis; env/gitignore; migrations runner | fresh setup verified, no credentials, one API health + web render; no feature code |
| 1 | schema first migration + fixtures + auth M1 | DB constraints and auth tests pass |
| 2 | pure scoring engine, simulator, snapshots, balls API | fixture score verified, sequence/rollback tests, live REST shows real stored balls |
| 3 | outbox, Redis, WS replay, client hook | disconnect/replay race tests, 50-client harness; early working deploy once owner approves |
| 4 | predictions/leaderboard | race/points tests, live ranks |
| 5 | chat + Redis sliding window + real moderation adapter | rate limit/moderation tests |
| 6 | AI commentary + grounded Ask + evidence | queue/delay/pinning/real-provider smoke |
| 7 | final UI, G1/G2 if core stable, reliability report | mobile + cross-replica/fault tests, genuine report |
| 8 | production check, docs, walkthrough, submission | live link/commit verified; honest limitations |

Commit examples: `chore: establish JS workspace and local infrastructure`, `feat(auth): enforce fan and admin roles`, `feat(scoring): persist atomic delivery and score projection`, `feat(realtime): recover ordered missed balls`, `test(replay): cover concurrent arrivals and publish failure`. No fake backdating; public repo create according to rules. The owner receives milestone evidence and can intervene. Independent review and required PR CI gate routine integration. Start at Stage 0 only in an empty repo. Initialize locally and obtain owner approval before creating or publishing a remote. In IDE terminal run required local commands yourself if available; if Docker missing, document installation/ask, don't claim tests pass. Show exact tree and diff, explain package.json scripts, env, pool and migration plan. Stage 0 does NOT include all modules or production configuration.

## 16. Walkthrough defense and demo checklist

Prepare a 20-minute narrative: 2 min product/rubric, 3 min live simulator and correct cricket stats, 4 min WS replay race demonstration with seq and two tabs/instances, 3 min prediction lock/points and chat moderation/rate limit, 3 min AI commentary delay and evidence-backed Ask plus refusal, 2 min outbox crash/recovery and reliability report, 2 min scalability/trade-offs, 1 min limitations and deployed link. Actual timing flexible. Demonstrate tests from real commit instead of memorizing buzzwords.

Questions: Why direct SQL? Explicit transactions/locks, fewer abstractions, easier to audit (ORM also possible). Why store history+snapshot? Durable replay and efficient reads, atomic update cost. Why not SSE/poll? Required native WS and low-latency push, match rooms; SSE could serve one-way but contract is WS. Why register before checkpoint? Closes race where new committed event happens between history query and subscribing. What if 109 before 107? Buffer and query 107..108; dedupe, never jump. Why Redis insufficient? Transient pubsub, not durable; DB is authority, outbox and reconciliation recover. Why outbox not exactly once? External publish not atomic with mark; duplicate after crash; idempotent clients. Prediction race? Shared row lock and unique constraint. Why sliding window? Fixed window boundary bursts; Redis Lua atomic across replicas. Why AI grounded? Planner restricted, static SQL, checkpoint, deterministic answers/evidence, honest refusal. Why separate AI worker? External latency independent of scoring. What breaks first at 100k fans? Per-replica memory/socket FDs, CPU serialization/event loop, egress, Redis fan-out and reconnect surge; measure before claiming capacity; horizontal scaling, bounded queues, backpressure, reconnect jitter and DB replay limits. Why 2GB host? Initial budget, monitor and scale after evidence. What limitations? Simplified cricket, provider quota, DB primary and single simulator SPOFs, partial-over policy, no exactly once delivery, pending bonus. Discuss which decisions tested vs theoretical. Keep docs updated and explain each changed file in simple English.

## 17. Deliverables and open decision log

- `README.md`: setup, env example, local/test commands, architecture link, exact API routes, test accounts (safe), deployed URL, honest completed checklist, AI usage and limitations.
- `ARCHITECTURE.md`: HLD, ERD, state machine, transaction boundaries, outbox/replay, security, failure modes, trade-offs.
- `docs/DECISIONS.md`: timestamp, issue, alternatives, selected option, reason, downside, owner approval status; record proposed defaults above.
- `docs/PROGRESS.md`: milestone tasks, current branch/commit, next action, blockers; update after every confirmed milestone.
- `docs/AI_USAGE.md`: how Codex/Sarvam used, what human reviewed, actual model/usage/quota and failures; no secret data.
- `docs/TEST_REPORT.md` and JSON: observed test outcomes only, reproducible commands, git hash/date/env, measured latency/replay and limitations.
- `docs/DEMO.md`: walkthrough steps and answers.

Before final implementation, confirm original organizer exact field names, route auth, first-over open timing, partial-over scoring, ball rules/free hit, AI model/quota, deployment domain/size, and bonus. If uncertain, label defaults and ask; never make requirement changes silently. The user explicitly wants to understand the code, not simply ship AI-generated code.
