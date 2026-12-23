# Stage 1 Database Schema and M1 Authentication Implementation Plan

> **For implementation after owner approval** Use the executing-plans skill and complete the tasks in order.

**Goal** Create the PostgreSQL domain schema, seed the scheduled demo safely, and deliver signup, login, and reusable fan/admin authorization.

**Architecture** PostgreSQL enforces row validity, ownership links, and uniqueness. Express handles authentication using the existing pool, and later milestones use the schema to record real deliveries and serve guest reads.

**Tech stack** JavaScript ESM, Express, PostgreSQL 17 via `pg`, Zod, bcrypt, `jsonwebtoken`, Vitest, and Supertest.

**Spec** [`KRIKBUZZ_CODEX_CONTEXT.md`](../../../KRIKBUZZ_CODEX_CONTEXT.md), especially §§3–5, 14, and 15, and [`AGENTS.md`](../../../AGENTS.md).

## Global constraints

- Use the existing npm workspaces, migration runner, bounded database pool, and transaction helper. Keep direct SQL parameterized. Use a dedicated test database and synthetic credentials for database and auth tests.
- Preserve the exact health response and required API paths. The official brief takes precedence where available. Keep the existing Stage 1 and Stage 2 boundary. Stage 1 verifies roles through the actual middleware in a test app. Stage 2 will verify the real guest match/ball reads and the admin simulation endpoint against the scoring engine.
- Keep local secrets out of Git, API responses, and logs. Local fixtures and the admin command must be safe to rerun. Use forward migrations for later changes.

## Review focus

- Concurrent signup with different casing/spacing of the same email must create one account. Covered in task 3.
- A match's current-cycle pointer and delivery rows must reject a cycle belonging to another match. Covered in task 1.
- The demo seed must preserve a match's existing active cycle and sequence when rerun. Covered in task 2.
- Bcrypt input limits apply to UTF-8 bytes. Test multibyte passwords that fit and exceed the limit in task 3.
- A formerly privileged user must lose access when the database role changes, even with a previously issued valid token. Covered in task 4.

## Database design

The initial SQL migration creates the domain tables in dependency order. Use app-generated UUIDs for entity IDs, a stable text ID such as `demo` for matches, `timestamptz` for timestamps, `bigint` for delivery sequence values, and integer scoring counters. Use lowercase `snake_case` names, named `CHECK` and `UNIQUE` constraints, referential constraints that protect durable history from deletion, and `NOT NULL` wherever a value is required. Leave pending values such as final sequence, result, and scoring timestamp nullable until known. PostgreSQL automatically indexes primary keys and unique constraints. Select additional indexes using leading columns that match actual filter and sort keys. [PostgreSQL 17 constraints](https://www.postgresql.org/docs/17/ddl-constraints.html), [multicolumn indexes](https://www.postgresql.org/docs/17/indexes-multicolumn.html).

| Migration order | Tables, relationships, and constraints |
|---|---|
| 1 | `users` requires a normalized, unique email, name, password hash, and a `fan` or `admin` role. `teams` has unique names and abbreviations. Each `players` row belongs to a team and is unique by `(team_id, name)`. |
| 2 | `matches` references two distinct teams and has `last_seq >= 0`. `match_cycles` belongs to a match, has positive `cycle_no` unique per match, and allows innings 1 or 2. After both tables exist, add the composite FK from `(matches.id, current_cycle_id)` to `match_cycles(match_id, id)`. A new scheduled match may have no current cycle. |
| 3 | `innings` belongs to a cycle and is keyed by `(cycle_id, number)`. `overs` belongs to an innings and adds `over_no` to that key. Checks cover distinct batting/bowling teams, innings 1–2, overs 1–20, wickets 0–10, legal balls 0–120 per innings and 0–6 per over, nonnegative scoring counters, and allowed statuses. `player_stats` links a player to an innings and holds nonnegative counters. |
| 4 | `balls` belongs to both a match's cycle and a specific over through composite FKs. Its primary key `(match_id, seq)` identifies a committed delivery across cycle rollovers. A unique key on `(cycle_id, innings, over_no, delivery_in_over)` guards against duplicate positions, including illegal deliveries. Validate positive sequence and delivery index, legal-ball counter range, allowed extra types, and `total_runs = bat_runs + extra_runs`. Store each post-ball replay event in `jsonb`. |
| 5 | `predictions` links a user to a specific over with a unique user/over key, valid bucket and status, and points limited to `0`, `3`, `10`, or `NULL`. `chat_messages` links a user to a cycle of the named match. `ball_commentary` allows one row per ball via its composite FK and PK. `innings_summaries` allows one summary per innings, with a JSON array of exactly three highlights and a checked source. `outbox_events` links to a match, has a unique dedupe key, and stores publication, lease, and retry state. |

| Index | Access pattern |
|---|---|
| Unique `users(email)` and PK `users(id)` | Login and current-role lookup |
| Unique `match_cycles(match_id, cycle_no)` | Latest cycle for a match via a backward scan |
| PK `balls(match_id, seq)` | Ordered guest history and reconnect replay by sequence |
| `balls(cycle_id, innings, seq)` and the delivery-position unique key | Cycle/innings range reads and delivery lookup by over. The unique key already covers the `(cycle_id, innings, over_no)` prefix. |
| `predictions(cycle_id, user_id)` and `predictions(cycle_id, innings, over_no)` | Cycle leaderboard/user reads and scoring submissions for a completed over |
| `chat_messages(match_id, created_at, id)` | Stable match chat pagination |
| `outbox_events(available_at, created_at) WHERE published_at IS NULL` | Poll unpublished events in dispatch order |

Audit the leading prefixes on FK columns as part of the migration. Reuse existing indexes and add uncovered FK indexes where relationship lookups or parent maintenance justify them. Avoid speculative JSON indexes. Each additional index adds work to inserts and updates. [PostgreSQL 17 partial indexes](https://www.postgresql.org/docs/17/indexes-partial.html).

The schema can reject duplicate delivery keys and cross-match links immediately. Stage 2 will enforce contiguous sequence and score consistency by locking the match row, allocating `last_seq + 1`, and committing the ball, projections, and outbox row together. The match's counter continues across cycles. Player eligibility, strike changes, and current-over transitions belong to the scoring engine and its transaction tests. Stage 3 uses the stored sequence and post-ball events for replay.

## Task 1 — Verify and apply the initial schema

**Files** Create `database/migrations/0001_initial_schema.sql`, `tests/integration/schema.test.js`, and `tests/integration/helpers/postgres.js`. Update `database/migrations/README.md`, root `package.json`, and `.github/workflows/ci.yml` so CI runs the required test suite with disposable PostgreSQL 17. Configure `npm test` for unit and contract tests and `npm run test:integration` for the database tests, with a required `TEST_DATABASE_URL` scoped to a dedicated test database. Never fall back to `DATABASE_URL` for integration tests.

**Interfaces** `npm run db:migrate` consumes `DATABASE_URL` and writes the migration record to `schema_migrations`. The test harness supplies an isolated test URL as the child command's `DATABASE_URL` and provides a pool for test assertions.

- [x] Add real PostgreSQL assertions for first apply and repeat apply, invalid role and counter, invalid current cycle and wrong-match ball, duplicate ball sequence and position, duplicate prediction, invalid highlights shape, and restricted deletion. Exercise concurrent startup and verify a deliberately failed migration in a disposable fixture leaves neither its DDL nor its ledger entry committed.
- [x] Run `npm run test:integration -- tests/integration/schema.test.js` and observe the domain tests fail because the tables or constraints are missing. Distinguish connection or harness failures from the intended red result.
- [x] Add the numbered SQL migration in the order above. Use the runner's existing advisory lock, checksum, and per-file transaction. Verify the existing runner behavior against PostgreSQL before changing its implementation.
- [x] Rerun the focused suite. A second apply leaves one ledger row, and a failed migration rolls back cleanly.

## Task 2 — Seed the scheduled demo

**Files** Create `database/seeds/demo.js` and `tests/integration/demo-seed.test.js`. Update root `package.json`, `.env.example`, and `database/seeds/README.md`.

**Interface** `npm run db:seed` reads `DATABASE_URL`. It inserts synthetic teams and squads with stable IDs plus the scheduled match `demo`, initially with `last_seq = 0` and `current_cycle_id = NULL`.

- [x] Add a test for initial seed, repeat seed, and seed after the test moves the match to a different valid sequence and cycle. Assert the same fixture IDs and that the existing match state survives rerun. Run `npm run test:integration -- tests/integration/demo-seed.test.js` and observe the seed command is missing.
- [x] Insert prerequisites and match in one transaction using explicit `ON CONFLICT ... DO NOTHING` targets. Fail clearly on a conflicting natural key with a different ID so the whole seed rolls back. Align `.env.example` with Compose host ports `5433` for PostgreSQL and `6380` for Redis.
- [x] Rerun the seed suite and confirm the scheduled fixture and existing state are both preserved as expected.

## Task 3 — Deliver signup and login

**Files** Create `apps/api/src/modules/auth/{routes,service,repository,password}.js`, `packages/shared/src/auth.js`, `tests/contract/auth.test.js`, and `tests/integration/auth.test.js`. Update `apps/api/src/{app,server,config}.js`, `apps/api/package.json`, `packages/shared/package.json`, `package-lock.json`, and `tests/unit/config.test.js`.

**Interfaces** `createApp({ checkReady, pool, authConfig } = {})` accepts injected dependencies for test startup. `POST /api/auth/signup` accepts `{email,password,name}` and returns HTTP 201 with `{token,user}`. `POST /api/auth/login` accepts `{email,password}` and returns HTTP 200 with `{token,user}`. Public auth response `user` contains `{id,email,name,role}`. Normalize email with trim and lowercase and trim the name. Use name length 1–80 and password length 8–72 UTF-8 bytes as proposed defaults.

- [x] Add failing tests for persistence and successful login, malformed input, a supplied `role: "admin"` returning 400, duplicate normalized email returning 409 under concurrent signup, wrong or unknown credentials returning the same 401 error, multibyte password limits, and no password/hash in responses. Exercise invalid auth startup configuration without logging secret values.
- [x] Run `npm run test:contract` and `npm run test:integration -- tests/integration/auth.test.js` and observe missing auth behavior.
- [x] Wire route validation, explicit `fan` assignment, async bcrypt at the proposed cost of 12, a parameterized insert that maps the named email unique violation to 409, and login using the stored hash. Validate JWT configuration at API startup with a secret generated from at least 32 random bytes and a default TTL of one hour. Issue a token with HS256, a user ID as `sub`, and fixed service issuer and audience verified by the guard in task 4. The default bcrypt work factor needs measurement on the deployment host. [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [JWT best practices](https://www.rfc-editor.org/rfc/rfc8725).
- [x] Rerun both suites and verify `GET /api/health` still returns exactly `{"status":"ok"}` without authentication. Keep setup for the real API fail-fast when required auth settings are missing.

## Task 4 — Verify roles and provision the admin

**Files** Create `apps/api/src/middleware/auth.js`, `database/seeds/admin.js`, and `tests/integration/admin-seed.test.js`. Extend the auth contract/integration tests and update root `package.json` and seed instructions.

**Interfaces** `authenticate({ pool, authConfig })` parses Bearer credentials and loads the user into `req.user`. `requireRole(role)` checks that user's current role. `npm run db:seed:admin` requires `DATABASE_URL`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD`.

- [x] Test protected handlers mounted only in the Supertest fixture. Assert 401 for missing, invalid, expired, and tampered tokens. Assert 403 for a fan at the admin handler and 200 for an admin. At the fan handler, assert 200 for a fan and 403 for an admin under the proposed distinct-role policy. Change the stored admin role and retry the same token at the admin handler to assert immediate 403. Cover the admin seed's initial insert, repeat run, and refusal to promote an existing fan or replace an existing password.
- [x] Run `npm run test:contract` and `npm run test:integration -- tests/integration/auth.test.js tests/integration/admin-seed.test.js`. Observe the missing guard and provisioning behavior.
- [x] Verify token signature, algorithm, issuer, audience, expiration, and UUID subject, then fetch the user's current role from PostgreSQL. Reuse the password-hashing code for explicit admin creation. Handle an email conflict atomically, preserve the existing admin on repeat, and refuse an existing fan collision. Keep the guard ready to mount on the real Stage 2 simulation route.
- [x] Rerun the suites and confirm ordinary signup still creates only fans.

## Stage 1 completion gate

- [x] Run `npm run lint`, `npm test`, `npm run test:contract`, `npm run test:integration`, and `npm run build`. Smoke-test setup, migration, seeding, public health, signup, and login on local disposable infrastructure. Record exact commands, environment, failed checks, and checks pending. Include a five-question owner walkthrough covering composite keys, seed safety, duplicate signup, current-role authorization, and the match sequence transaction.
- [x] Update `README.md`, `ARCHITECTURE.md`, `docs/PROGRESS.md`, `docs/DECISIONS.md`, `docs/TEST_REPORT.md`, and `docs/AI_USAGE.md`. Present the diff and pause for owner review before Stage 2.

## Defaults for owner review

- Stage 1 is the API auth slice. Match reads and `POST /api/matches/:id/simulate` use the real scoring engine when Stage 2 lands. Browser auth UI and token storage are later UI work. Authentication rate limiting remains a proposed follow-up before public exposure.
- Treat the signup status, input limits, spoofed-role rejection, and one-hour JWT TTL as implementation defaults. Admin and fan are distinct participation roles unless the official brief specifies otherwise. Confirm any official auth or public-read payload variations before freezing the contract.
- Keep first-over timing, partial-over scoring, and free-hit policy open for the scoring/prediction milestones. The Stage 1 fixture starts with a scheduled match and empty delivery history so those decisions remain independent of seed data.
