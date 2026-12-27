# Stage 0 test report

Date: 23 Dec 2026 IST. Environment: local agent Linux, Node v24.24.0, npm 11.21.3.

| Check | Status | Evidence |
|---|---|---|
| npm install | PASS | 328 packages installed; package-lock.json generated |
| npm run lint | PASS | exit 0 |
| npm test | PASS | 3 Vitest files, 11 tests passed (health, config, transaction helper with fake DB client) |
| npm run build | PASS | Vite production build succeeded |
| GET /api/health | PASS | HTTP 200, exact {"status":"ok"} |
| Vite proxy /api/health | PASS | HTTP 200, exact {"status":"ok"} |
| GET / on Vite | PASS | HTTP 200 |
| Readiness without configured dependencies | PASS | HTTP 503, {"status":"not_ready"} |
| Browser rendering | NOT RUN | only build and HTTP smoke checked |
| Docker Compose / real PG / Redis / migrations | NOT RUN | Docker and database services are unavailable in the agent environment |
| GitHub Actions CI | NOT RUN locally | workflow added; check its actual remote run separately |
| Simulator, replay, auth, AI, load test | NOT IMPLEMENTED | later milestones |

Warnings: npm reported an environment proxy-config warning, an ESLint v9 support/deprecation warning, and an esbuild install-script allowlist notice. Build and tests passed under the available install; update the tooling deliberately later instead of bypassing script approval.

## Stage 1 steps 1–2

Environment on 23 Dec 2026 IST was the local macOS workspace on branch `stage-1-schema-and-demo`, Node v26.4.0, Vitest 4.1.12, and disposable Docker PostgreSQL 17.12. Integration commands used `TEST_DATABASE_URL` targeting `krikbuzz_test`; each test used a fresh schema. The CI workflow pins the repository's Node 24 and PostgreSQL 17.

| Check | Observed result |
|---|---|
| `npm run test:integration -- tests/integration/schema.test.js` | Before the migration, seven failed as expected because the schema was absent and the existing runner's rollback test passed. After the migration, all eight passed. |
| `npm run test:integration -- tests/integration/demo-seed.test.js` | Before the seed script, all three failed as expected because the entry point was missing. After adding it, all three passed. |
| `npm run test:integration` | Passed, 11 tests across two files. |
| `npm test` | A sandboxed baseline failed five HTTP tests with `listen EPERM`. With local listener access, all 11 unit and contract tests passed. |
| `npm run test:contract` | Passed, all five health contracts. |
| `npm run lint` and `npm run build` | Both exited 0. |
| `npm run db:migrate` and `npm run db:seed`, twice in the disposable database | Both pairs exited 0. SQL showed two teams, 22 players, zero cycles, and `demo` scheduled at sequence zero. |
| Hosted CI, full Compose and browser smoke, Stage 1 auth and admin provisioning, scoring, and replay | Pending. The database slice used a disposable PostgreSQL container. |

### Review questions

1. Why use `(match_id, id)` for the cycle pointer? The cycle UUID can exist in a different match, so the foreign key verifies both identities.
2. How does PostgreSQL protect email uniqueness? The check accepts only canonical addresses and the unique key arbitrates duplicate inserts.
3. Why can a seed run again after play starts? Stable fixture IDs are inserted with `ON CONFLICT (id) DO NOTHING`, so the seed never updates the match row.
4. Why can two illegal deliveries have the same legal-ball number? `delivery_in_over` counts all deliveries and is the unique position within an over. `legal_ball_no` counts only legal deliveries.
5. What will make sequence contiguous? The scoring transaction will lock the match, allocate `last_seq + 1`, and commit it with the delivery, score, and outbox row.

## Stage 1 steps 3–4

Local macOS workspace on `stage-1-schema-and-demo`, Node v26.4.0, Vitest 4.1.12, and disposable PostgreSQL 17.12. Integration commands used an explicit `TEST_DATABASE_URL` for `krikbuzz_test` with fresh test schemas.

| Check | Observed result |
|---|---|
| Signup/login and config tests before implementation | Six auth contract cases and three integration cases returned `404` because the auth routes were missing. Two config cases failed because the auth config function was missing. Existing health contracts passed. |
| Guard and admin tests before implementation | The guard suite reported the missing middleware module. All three provisioning cases failed because the CLI entry point was missing. |
| `npm test` | 19 passed across four files. |
| `npm run test:contract` | 11 passed across two files. Included in the `npm test` total. |
| `npm run test:integration` | 20 passed across five files. Includes concurrent signup, invalid credentials, expired/tampered or mis-scoped JWTs, current-role changes, and repeat/fan-collision admin provisioning. |
| `npm run lint`, `npm run build`, `git diff --check` | All exited 0. |
| Disposable real-server smoke | `db:migrate`, `db:seed`, and `db:seed:admin` twice exited 0. Missing JWT key prevented startup. Valid startup returned the exact public health payload, signup returned 201, and fan and admin login both returned 200. |
| Hosted CI for steps 3–4, production bcrypt cost, browser auth, and real protected match routes | Pending. Stage 1 exercised the actual guards on test-only routes. |

Dependency installation first hit sandbox DNS restrictions and succeeded with approved registry access. npm reported pending install-script approvals for bcrypt and esbuild under the local npm version. The bcrypt runtime, integration tests, and web build ran successfully with the installed packages.

The pre-push integration rerun exposed an intermittent `teams_name_key` violation between concurrent demo seed commands. The seed now takes a transaction-scoped advisory lock before inserting fixtures. The concurrency test runs six seed processes and still verifies rollback for a genuine different-ID collision in a separate case.

### Auth review questions

1. What decides the winner in a concurrent signup? The canonical email unique constraint, used directly as the insert conflict target.
2. Why validate password bytes? Bcrypt operates on up to 72 bytes, and one character can occupy multiple UTF-8 bytes.
3. Why does an old admin token stop authorizing immediately after a demotion? The guard reads the account role from PostgreSQL on each protected request.
4. Why is admin provisioning safe to repeat? It uses an insert-only conflict path and reads the existing role to distinguish an existing admin from a fan collision.
5. Where will delivery sequencing and prediction locking live? In match-scoped transactions in the scoring and prediction milestones, with PostgreSQL keys as the final defense against duplicates.

## M2.1 match initialization

Stage 1 PR #1 was merged after the GitHub Foundation checks passed on the branch and the PR. Local M2.1 integration tests used disposable PostgreSQL 17 via `TEST_DATABASE_URL`.

| Check | Observed result |
|---|---|
| `npm run test:integration -- tests/integration/match-initialization.test.js` before implementation | Failed because the match service module was absent. |
| Same focused suite after implementation | Six passed. Covers seeded state, repeat calls after play advances, five concurrent calls, exact sequence rollover, real PostgreSQL rollback and retry, missing matches, and incomplete squads. |
| `npm test` | 19 unit and contract tests passed. |
| `npm run test:integration` | 26 PostgreSQL integration tests passed. |
| `npm run lint`, `npm run build`, `git diff --check` | All exited 0. |
| GitHub Foundation checks for M2.1 | Passed on the [branch push](https://github.com/viveksarathe/krikbuzz-live/actions/runs/51290303140) and on [PR #2](https://github.com/viveksarathe/krikbuzz-live/actions/runs/51312338390) for implementation commit `4ee05c8`. |
| Merge verification | [PR #2](https://github.com/viveksarathe/krikbuzz-live/pull/2) merged after CI passed and source review found no unresolved concurrency, rollback, sequence, or scope issues. The merge commit is `19bd97bc081c97cfeb41de07a7cbbf1fcc83acea`. Local `main` was fast-forwarded to that commit. |
| Match HTTP and worker smoke | Pending. The service has no HTTP or worker caller in this slice. |

The pre-merge local rerun passed all 45 tests, lint, and build.

### M2.1 review questions

1. What prevents concurrent initialization from creating two cycles? The transaction locks the match row before inspecting its active cycle.
2. What constitutes a safe repeat? The same active cycle is returned without writes or state resets.
3. What happens if the last SQL write fails? PostgreSQL rolls back the earlier cycle, innings, stats, and over inserts.
4. Why is the sequence still zero for a fresh demo? Initialization prepares the next cycle's first sequence. Only a committed delivery advances `matches.last_seq`.
5. How are opening positions chosen? The home squad bats first in fixture UUID order and the first away specialist bowler opens.

## M2.2 pure delivery scoring

Local verification on `m2-delivery-scoring` from `87664e3`, with disposable PostgreSQL 17 for the unchanged database integration suite.

| Check | Observed result |
|---|---|
| `./node_modules/.bin/vitest run tests/unit/scoring.test.js` | Initially failed on the missing scoring module. Two added validation cases then failed on an impossible illegal-delivery or free-hit state. After the corresponding implementation, all 73 scoring cases passed. |
| `npm test` | 92 passed across five files, including all 73 scoring cases. |
| `npm run test:integration` | All 26 existing PostgreSQL cases passed. Scoring has no database integration in this slice. |
| `npm run lint`, `npm run build`, `git diff --check` | All exited 0. |
| Match delivery transaction, HTTP and worker smoke | Deferred to later slices. |

### M2.2 review questions

1. What changes on a wide or no-ball? The delivery position and credited runs change. The legal-ball number stays put, and the persistence layer later assigns a match sequence to the committed delivery.
2. Why carry an explicit boundary marker? An all-run four earns four batter runs without adding a boundary to the batter's stats.
3. What happens to strike on the sixth legal ball? The end-of-over swap is applied after any running swap or wicket replacement when the innings continues.
4. Why reject a no-ball plus byes? The single extra type cannot keep the penalty and the byes separately attributable.
5. What must survive restart? The committed score, last delivery position, current player IDs, boundary evidence, pending free hit, and match sequence checkpoint.

### M2.2 free-hit review

The restored-empty-over test failed with `Inconsistent or closed over` before the fix. After removing the over-local dependency, all 74 scoring tests passed as part of `npm test` (93 unit and contract tests). The regression suite also verifies repeated no-balls and wides at the sixth legal-ball position, legal sixth-ball consumption, and scoreless wickets counted as dots. All 26 PostgreSQL integration tests, lint, build, and `git diff --check` passed. Free-hit database restoration is deferred to M2.3.

## Autonomous setup baseline

Baseline tested on the clean development worktree at `eba6dce`. Node v24.24.0 and npm 10.9.2 were selected via `npx --yes --package=node@24 -c '…'`; the original checkout's Node was left unchanged.

| Check | Observed result |
|---|---|
| `npm ci` | 346 packages installed. npm emitted an ESLint 9 support/deprecation warning. |
| `npm test` | 93 unit and contract cases passed. |
| `npm run lint` and `npm run build` | Both passed. |
| `npm run test:integration` | 26 tests passed on a disposable PostgreSQL 17 container. |
| Concurrent integration suites | Match initialization (6) and demo seed (3) passed in parallel using distinct random schemas in one disposable test database. |
| Existing local services | Docker and Compose reachable, PostgreSQL 17.12 ready, Redis 7.4.12 replied `PONG`. |
| `npm audit --audit-level=high` | Exit 0, zero vulnerabilities reported. |
| Codex config and permissions probe | TOML and trusted-project prompt construction passed. A separate `:workspace` process allowed a workspace write and denied a sibling directory write. A `:read-only` process could read the checkout and denied a write within it. |
| Windows/production/browser testing | Pending. Playwright registry metadata was reachable. Browser binaries and E2E tests were not installed or executed. |

The three pilot agents inspected the pinned baseline concurrently and performed no project writes. The root observed a live message acknowledgement and a completed reviewer resuming via follow-up. See [EXECUTION_PLAN.md](EXECUTION_PLAN.md) for sourced findings and next-milestone acceptance tests.

## M2.3 local verification of `9c54da5b11d0e9da487ac8931286aa3db15c02d4`

Branch `m2-3-transactional-delivery` against `c864eccb18426280ebd4f14eff840910f4ade672`. Node 24 via `npx --yes --package=node@24 -c '<command>'`, clean npm install, disposable PostgreSQL 17 Alpine on loopback port 55423, TEST_DATABASE_URL targeting the test-only database. Host initdb failed at shared-memory creation under the sandbox. The separate Docker instance worked.

- `npm run test:integration -- delivery.test.js` first failed because advanceDelivery was missing. All 8 new cases subsequently passed. Lint initially flagged an unsafe throw in finally. The assertion now runs after cleanup.
- `npm run lint && npm test && npm run test:integration && npm run build` exited 0. 93 unit/contract tests in 5 files and 34 integration tests in 7 files passed. The Vite build completed.
- PostgreSQL checks include a boundary, wide and single yielding 6/0 at 0.2, restart during a free hit, first-ball locking, two observed blocked writers, deferred outbox failure and retry, all-out, chase, tie, defense, cycle rollover and the 120-legal-ball limit. See tests/integration/delivery.test.js.
- Hosted CI, timed simulation, REST match reads, dispatch, replay latency and deployment have no M2.3 evidence here.

### Exact-head verification

Independent read-only review cleared `b2cef75959a2774d900a77f7c9f3a88b034376b4`. On that head the Docker database stopped accepting connections. The integration harness failed at the initial database query (31 failed, 3 skipped). Docker returned HTTP 500 on container inspection. A new disposable local PostgreSQL cluster listening only on a private Unix socket restored testing. On Node 24.24.0, `npm run lint && npm test && npm run test:integration && npm run build` then passed with 93 unit/contract and 34 integration tests. PR CI remains unverified.

The independent reviewer also cleared `f6dc4207f3928db0849ac68c49e8d931ef2c5d96` after the checkpoint update. The same Node 24.24.0 command passed on that exact commit with 93 unit/contract cases and 34 PostgreSQL cases. The private feature push succeeded. PR creation failed at GitHub repository lookup. No hosted check is counted as passed.

PR #6 follow-up: independent review cleared `6bdd9542e49504725728ad4c656d951ebd9056fd`. Node 24 lint, 93 unit and contract tests, 34 isolated PostgreSQL tests and build passed at this final head. GitHub reported both check jobs successful. [Check evidence](https://github.com/viveksarathe/krikbuzz-live/actions/runs/51525469349). Verified main merge `36a0c8d51c30bd2ce94ca2ef21fd7ee32c816f08`.

## M2.4 — local acceptance

- Fresh Node 24.24.0 install via `npm ci --no-audit --no-fund` succeeded with an ESLint deprecation warning. Tests used an isolated PostgreSQL cluster with a private Unix socket and a random schema per test.
- The initial list returned 404. The simulator tests initially lacked their modules. A first REST run failed 5 of 7 cases when a query selected the chase target from innings. Teardown also hit a deadlock while concurrent requests were still active. The target belongs to match_cycles. After correcting the join all 7 cases passed. The cadence test initially read undefined. Config now supplies a validated default.
- With TEST_DATABASE_URL pointing to the disposable test database, `npx --yes --package=node@24 -c 'npm run lint && npm test && npm run test:integration && npm run build'` exited 0. 97 unit and contract cases in 6 files and 43 PostgreSQL integration cases in 9 files passed. Included guest reads, 251 deliveries spanning pages and cycles, admin access, writer overlap, holder loss and restart. Timer unit tests use virtual time. No M3 fan-out latency or deployment result is implied.

## M3 — local realtime checks

PR #7 [Foundation checks](https://github.com/viveksarathe/krikbuzz-live/actions/runs/51528146151) passed for reviewed head `6a2d2209af5f4d082f0067b53f02603801acd85b`. The verified merge is `ac3b20f6266f81ffd68f03afdd68a26df6e6d5da`.

M3 began with missing-module failures for replay and dispatch. The first [loopback run](m3-load.json) passed, but review found a live delivery stall behind blocked history. The new regression failed on the old pump. Separate live and historical reads now pass the gated test. A failed post-publication acknowledgment leaves a lease. A fresh pool reclaims the row after simulated expiry and the guest sees each ball once.

At `514f38d28a25c11b0e6ee8442beb01063a684447` Node 24.24.0 passed lint, 103 unit and contract tests, 49 integration tests and the production web build. Run `npm run lint && npm test && npm run test:integration && npm run build` with isolated TEST_DATABASE_URL and TEST_REDIS_SOCKET. The load harness uses real local WebSockets, Redis and PostgreSQL. Its latency includes the pre-commit timestamp and uses the same clock at both ends. Production and multi-replica performance remain unmeasured.

[After the fix](m3-load-fixed.json), `npm run test:load` passed all three tests. 50 clients received 1500 frames from 30 balls over 58334 ms. Misses 0, duplicates 0, failures 0, late frames 0. Latency in ms was p50 7, p95 28, p99 47, maximum 47. One loopback replica with the test driver issuing the deliveries directly.

## M4 — prediction and ranking

M3 [PR CI](https://github.com/viveksarathe/krikbuzz-live/actions/runs/51558409093) passed on reviewed head `3b1470ee0574783f7f7a5760b0a1fa92fa12fafa` before merge `0050b75988affb16a2c3325ace38db99dfc97dd1`.

- The first prediction request returned 404. The rule tests initially lacked their module. An attempted injected draw failed against the public cursor hash. The final generator uses random bytes and a pure draw function for deterministic tests.
- The first integrated run passed 119 unit and contract tests and 55 of 56 integration tests. The simulator test captured a stale follower PID before polling. It now obtains the current PID on each check and separately verifies that the opening window exists before a delivery.
- Node 24.24.0 with isolated PostgreSQL and Redis passed `npm run lint && npm test && npm run test:integration && npm run build` with 119 unit and contract cases and 56 integration cases. The prediction suite checks concurrent guesses, first-wide lock contention, all nine scoring pairs, dense ties, cancellations, cycle isolation, rollback, retry, private history and the leaderboard outbox. No deployment or live provider checks ran.

Review of `1e145e24a194b608dd32bc32fc5f997a801f1523` found a missing successor over when upgrading mid-over from M2.4. A test-only trigger suppressed the preview on ball one. The prediction for over two returned 409 instead of 201. Completing the over now also ensures the next window exists, without replacing an existing one. The regression verifies that the next delivery commits at sequence 7.

## M5 — chat

PR #9 merged at `76c6844e67272c4a471bdc1a416b61fcbe6075e8` after [Foundation checks](https://github.com/viveksarathe/krikbuzz-live/actions/runs/51559509894) passed on `5b6b484e3c91d90a3c62161b4a3406e55d502ca3`. The final local run passed lint, 119 unit and contract tests, 57 integration tests and build.

The first M5 run used an unfinished QA file with an unclosed suite. After closing it, the missing chat route and provider module failed as expected. The completed suite passed `npm run lint && npm test && npm run test:integration && npm run build` with Node 24.24.0, isolated PostgreSQL and Redis via private sockets. 124 unit and contract tests and 66 integration cases passed. The nine chat cases include two Redis connections, concurrent attempts, expiry, disconnected Redis, rejected messages, provider failures, stale cycle and precise paging. Local request fixtures exercise the Sarvam adapter. No live provider call ran. The chat integration suite skips without TEST_REDIS_SOCKET or TEST_REDIS_URL.

The [first PR check](https://github.com/viveksarathe/krikbuzz-live/actions/runs/51560386070) failed on the simulator restart test at the first sequence assertion. The test started a long-interval leader immediately after releasing the previous client. PostgreSQL can still hold the advisory lock until that session closes. The test now observes lock release before starting the next worker. The first push check passed. A new review and CI run are required for the updated head.

## M6 — local evidence

PR #10 merged at `92b9771a4686c560278b65f87389b092990d0896`. The reviewed head `a9925aa76d90108a6e47a83d4a8d7d802aa8fa39` passed [PR CI](https://github.com/viveksarathe/krikbuzz-live/actions/runs/51560841193) and the local 124 unit and contract and 66 integration cases, lint and build.

The first commentary service and worker tests failed on missing modules. The initial Ask cases failed on missing routes. The full Node 24.24.0 run with isolated PostgreSQL and Redis passed `npm run lint && npm test && npm run test:integration && npm run build`. 130 unit and contract cases and 78 integration cases passed. A genuine BullMQ worker recovered pending deliveries and retried an injected provider error. Tests cover delayed calls, invalid output, odd tails, duplicates, rate limits, ties, refusals and checkpoint isolation. The installed BullMQ dependencies reported deprecation warnings for cron-parser and node-abort-controller. No paid or live provider test ran.

Review of `97b5bbf34662e9f2fed1e1b33bfaefbf2f9cee01` identified repeated provider calls and incorrect over ranges. The focused 401, 429 and short-chase regressions all failed before the fixes. After the fixes the Node 24 full suite passed 131 unit and contract tests and 80 integration tests, lint and build. The final run adds permanent failure isolation.

## M7 — match centre

PR #11 merged at `d67a445e07692bf787c5e8f04b5cb822a25c15b5` after review and [CI](https://github.com/viveksarathe/krikbuzz-live/actions/runs/51639246404) on `d29786bc75ca80eddbae2243a61216737f5cf99a`. Local lint, 131 unit/contract and 81 integration cases and build passed on that head.

M7 began with a missing scorecard and unbounded history. The initial browser command failed on argument forwarding. The Vite dev server then reported a plugin mismatch between major versions 7 and 8. After aligning Vite, the guest check failed against the old setup page. The first UI run exposed a text selector that included the brand mark. A separate full attempt used the wrong Chromium path. Real-server checks initially collided on port 5173. The test now uses its own port and isolated Vite cache.

On Node 24.24.0, lint, 136 unit and contract checks, 82 integration tests and the web build passed. With test PostgreSQL and Redis, `npm run test:e2e` passed 16 Chromium cases at 390 × 844 and 1440 × 900. Fourteen used HTTP and socket fixtures. Two used the local Express service, real Redis, PostgreSQL and Vite proxy. The proxy logged a connection reset at teardown. The suite verified guest navigation, protected actions, score and player updates, offline recovery, keyboard navigation, rejection and unsupported answers. Live AI and deployed tests remain pending.

The reviewer found that an imperative feed request failed outside the query cache. The new browser case failed on the original Retry button. Retry now reissues the failed request while keeping the same live socket. Reconnection also retrieves commentary for the retained window. The full browser suite now includes this regression on both viewports.

The first expanded Chromium run passed 18 of 20 cases. The retry tests restored the feed but expected a named bowler absent from the fixture. The scorecard fixture now includes Om Stone. The expanded suite also checks commentary recovery beyond the newest 50 balls.

## Autonomous workflow update

PR #12 passed [Foundation checks](https://github.com/viveksarathe/krikbuzz-live/actions/runs/51662175555) on reviewed head `4f6107c26bd53cb234757f8e26a7bca0234b3a67`. Local lint, build, 136 unit and contract tests, 82 integration tests and 20 Chromium cases passed. The final merge was `a908cea8d4bdf4e9bfef36e979771c4a77e5eeb6`. Python 3.14 tomllib validated the four Codex configurations against the model defaults, concurrency cap, security settings and merge policy.

## Prediction feedback

On Node 24.24.0 the timing tests initially failed at two boundaries and the mobile test timed out waiting for Change. After the fixes, `npm run lint`, `npm test` (139), `npm run test:integration` (82), `npm run build` and `npm run test:e2e` (22) passed with dedicated PostgreSQL and Redis. The browser run logged two Vite proxy resets during teardown. Mobile and desktop checked confirmation, a wide closing the window and a 6–10 guess earning 3 points for 11 runs. The integration suite covered extras, zero and cancelled overs. No live AI or deployed checks ran.

Review of PR #14 exposed two more failures on mobile. The Confirm control lost focus and a final snapshot could hide the next opening window. After restoring focus and refreshing finished snapshots, lint, 139 unit and contract tests, build and all 24 Chromium cases passed. The wide test now checks that the draft survives the preceding over's final ball.

## Live Sarvam smoke

On `d8f8ec1` with Node 24.24.0, a one-off smoke test ran production adapters against Sarvam with a five-request cap. It used real Express routes and an isolated PostgreSQL schema with a four and a wide. The first setup attempt failed validation for missing player IDs and sent zero requests. After supplying the seeded lineup, all five provider calls returned HTTP 200. Express returned 201 for normal chat and 422 for abuse. Ask returned 5 runs with evidence from both deliveries and refused an unrelated weather question. The commentary service persisted two lines, one for each delivery. This run did not exercise the continuous worker or a deployed instance.

## Live Sarvam browser rehearsal

On `d8f8ec1` with Node 24.24.0 and Playwright Chromium, the browser used loopback Vite, Express, WebSockets, an isolated PostgreSQL schema and temporary Redis. Initial startup hit an occupied Vite port and used zero requests. On a free port the browser saw 5/0, allowed cricket chat, rejected targeted abuse and showed only the allowed message. “What is the score in innings 1?” returned an unsupported answer despite HTTP 200 from Sarvam. The retry used a fresh fixture and asked “What is the current match score in runs and wickets?” The page showed 5 runs with evidence from balls 1 and 2. One commentary batch replaced both pending labels with grounded lines.

All five provider requests returned HTTP 200. The separate unrelated-question browser check was skipped to stay within the cap. It passed at the API level in the earlier smoke. Services and temporary test data were cleaned up. No continuous worker or deployed check ran.

## Organizer cadence validation

Node 24.24.0. The baseline passed 139 unit and contract tests. Updating the timing assertions first produced the expected three failures against the old 3000 ms target. After the fix, all 139 unit and contract tests, 82 PostgreSQL/Redis integration tests and 24 Chromium cases passed. Lint and build passed. Vite reported two socket resets at browser teardown. npm reported three moderate advisories during installation. The production dependency review remains open.

A one-off local check ran the real simulator, outbox, HTTP history and single WebSocket hub against an isolated PostgreSQL schema and temporary Redis. All 50 synchronized clients received all 16 deliveries in order, for 800 frames. The maximum delivery interval was 2767 ms. The two over-boundary samples were 2739 and 2767 ms. The largest event-timestamp-to-receipt interval was 121 ms on the shared local clock, with no frame over one second. A separate reconnect from seq 8 received seqs 9–12 before sync completed and continued live through seq 16. This evidence covers loopback only. The official 50-client check on the live URL and continuous AI validation have yet to run.

## Local release rehearsal

Node 24.24.0 passed lint, 140 unit and contract cases, and build. Compose 5.8.1 validated the release file and built both images. The isolated stack started PostgreSQL, Redis and the one-shot init, then reported API readiness. Only Nginx published a host port. API and web UIDs were 1000 and 101.

`node tests/load/release-smoke.js http://127.0.0.1:5286` passed before and after restarting the simulator. The first WS check replayed from cursor 13 through 14 and saw live seq 15. After restart the API returned the two contiguous balls after checkpoint 15 through 17. The production build, signup and login passed through Nginx both times. TLS, deployed checks and live AI were outside this rehearsal.

Headless Chromium at a 390 × 844 viewport showed Live status and rendered the scorecard from the production build.

`npm audit --omit=dev` reported three moderate entries for BullMQ and its cron-parser and semver dependencies. npm's suggested BullMQ update crosses a major version. The current queue uses a fixed numeric interval and passes no fan-provided cron expressions or version ranges to those parsers. Track the update and compatibility checks before live operation.

## G1 two-hub rehearsal

Compose ran two API replicas behind Nginx on an isolated loopback stack. A healthy sample had 25 sockets on each upstream and 300 in-order frames across 6 deliveries, with a 110 ms maximum from event timestamp to receipt. After stopping one replica, all 25 affected fans replayed from their own cursors and resumed live through the other replica. The first measurement attempt had an output-script error. The first failover attempt timed out while the proxy was connecting to the stopped upstream. A bounded connect timeout and up to two attempts fixed the rehearsal.

The focused realtime integration suite passed all four cases with isolated PostgreSQL and Redis. The new case disconnects Redis from the surviving hub, verifies replay from PostgreSQL, then reconnects Redis and verifies subsequent live delivery. Lint and all 140 unit and contract tests passed. Live URL grading remains pending.

## G2 innings highlights

The first focused unit run failed because the new summary service did not exist. On Node 24.24.0, lint, build and 141 unit and contract tests passed after implementation. The focused PostgreSQL summary and outbox suites passed four tests, including a chase ending on a wide, cycle rollover, retry exhaustion and duplicate processing. Both the mobile and desktop browser cases showed the three late highlights and their evidence after a summary event. The provider selection was controlled in these tests. No live calls or deployed verification ran.

A full integration run passed 84 cases. An initial full browser run hit an in-flight summary read race on desktop. The regression test now holds the stale read open while sending the summary event. After the fix all 26 Chromium cases passed and the build succeeded. Provider cooldown tests verified that eligible pending work keeps its attempt count and lease untouched during 401 and 429 pauses. All 13 cases in the three affected integration suites passed after that change.

## Offline scorecard

Node 24.24.0 passed lint, 141 unit and contract tests, the production build with its generated service worker, and all nine match REST cases. The initial lint run flagged browser cache globals in the test. Both Chromium viewports then passed the production-build offline reload, public-only cache inspection, empty offline state and return to Live. The tests used isolated PostgreSQL and a loopback server.

Independent review found the browser can report online while the match API is unreachable. Both Chromium viewports verified the saved scorecard and successful retry with the initial match request blocked while the browser still reported online. Lint and the production build also passed.

## Wicket alerts

On Node 24.24.0, lint, build, 142 unit and contract cases and 17 focused schema, scoring and alert integration cases passed. Browser tests passed on desktop and mobile for authenticated opt-in and opt-out with a controlled subscription. The sender fixture verified a committed wicket, request replay deduplication, opt-out before send and provider 410 cleanup. A worker unit test verified repeat deliveries reuse the same tag and request no re-alert. Provider TTL handles expiry and a per-wicket topic coalesces queued retransmissions. A device may still display a retransmission after the prior notification was dismissed. The first test of the revised worker timed out because the invalid-input fixture expected a completion callback. It passed after the fixture was corrected. No external push, credentials, deployed HTTPS or tab-closed notification was tested.

## Voice Ask

Node 24.24.0 passed lint, build and 142 unit and contract tests. All 36 Chromium cases passed with isolated PostgreSQL and Redis. The new cases used a controlled browser recognizer on both viewports to test an editable transcript, explicit submission, cancellation, no speech, permission refusal, tab changes and typed fallback when recognition is absent. Vite logged socket resets during teardown. No live microphone, speech-service or Sarvam calls ran.

## Viewer-only commentary

`npm test` passed all 142 unit and contract tests. Focused commentary, summaries and realtime integration passed all 16 tests using isolated PostgreSQL and Redis, including two hubs tracking the same room, no calls on old and idle balls, recovery of exhausted legacy retry rows, AI calls on watched balls and score updates during a provider cooldown. Lint and the production build passed. The initial default Vite command could not create a temporary config module through an external dependency symlink. Running Vite with `--configLoader runner` and then `node build-offline.js` passed in the isolated checkout. Live Sarvam, AWS, and public grading were not run.

### Capped live Sarvam commentary smoke

Passed on the viewer-only worktree with real local PostgreSQL and Redis, a loopback HTTP/WebSocket server and synthetic deliveries. A wrapper capped Sarvam at one outbound request with at most 160 output tokens. Empty-room seq 1–2 caused zero requests and persisted two fallback lines. With a WebSocket viewer, seq 3–4 caused one `sarvam-105b-conversations` request and persisted two AI lines. The request returned HTTP 200 in 392 ms to response headers and reported 770 input tokens, 23 output tokens and zero cached tokens. After the viewer disconnected, seq 5–6 caused zero requests and persisted two fallback lines. The result was verified through the commentary HTTP route. AWS, actual account debits, sustained usage, Ask and moderation were outside this smoke test.

## Shared ₹500 Sarvam budget

`npm test` passed 142 unit and contract tests, and `npm run test:integration` passed all 90 cases with isolated PostgreSQL and Redis. The budget tests verified concurrent denial before provider invocation, refund of unused reservation, persistence for a new caller, retention after a timeout, zero-budget denial and unsupported-model rejection. Lint, the Vite production build with `--configLoader runner`, offline bundle generation and `git diff --check` passed. No real provider or AWS verification ran for this change.


### Commentary prose revision

The local revision passed 142 unit and contract tests, lint and build. The first sandboxed contract run could not bind loopback; rerunning with loopback access passed. Database integration and browser E2E remain unrun.

Database integration: 90/90 with two workers. Browser: 36/36, including pending commentary, rejected text, and the rendered fallback on mobile and desktop. The browser test persists the fallback directly; worker scheduling is covered separately by integration tests. Earlier integration attempts exposed strict scoring schema rejecting metadata (fixed), a stale fixture expectation (fixed), and database setup and prediction timeouts under concurrent load.

Pre-release worker check: 11/11 commentary integration tests passed. With a viewer connected, unsupported provider prose resulted in fallback rows and durable commentary outbox events.

### Commentary lookahead

Passed 92 integration tests with two workers, 142 unit and contract tests, 36 desktop/mobile browser tests, lint and production build. The new tests verify speculative balls are not persisted early, individual rejected lines fall back, admin advances invalidate the plan, late batches do not delay scoring, and embedded commentary appears for live and replayed events. Browser and integration tests used provider fixtures. Live Sarvam timing, cost per accepted line and production cadence with lookahead enabled remain unverified.

Viewer-only lookahead: 14/14 commentary integration tests passed using a separate Redis database. The first run shared viewer leases with the preview and failed an exact lease-count assertion. A separate local preview sample returned three deterministic score updates while no viewer was connected.

Updated per owner review: the buffer can use previously prepared AI lines after viewers leave. All 14 commentary integration tests passed, including draining the prepared batch, switching to deterministic score updates, and confirming the provider call count stays at one.

### Ask, session and branding

All 94 database integration tests passed, including direct score and player calculations and the idempotent demo reseed. Two focused browser tests passed for mobile and desktop sign-in persistence, sign-out clearing, and the favicon link. Lint and build passed. Full browser suite and real Sarvam checks were not rerun for this change.

CSK vs RCB preview: all three demo-seed integration tests passed. Confirmed both crests loaded and the page fit without horizontal overflow at 390 px and 1,440 px. Lint and production build passed.

Ask ranking follow-up: best or worst without a metric now requests clarification. Fewest runs uses committed deliveries and includes only batters who faced at least one ball. All eight Ask integration tests passed. Pending deployment.

Recent overs: all nine Ask integration tests passed. The exact wording "last 3 over total run" returned 55 runs across exactly three completed overs, including a wide and excluding the incomplete fifth over. Lint and build passed.

### 2026-12-27 · Ask update on e8888a1 plus local changes
Initial sandbox npm test failed 11 loopback contracts (EPERM), passed after granting local ports. Final npm test passed 147/147. npm run test:integration -- tests/integration/ask.test.js passed 10/10 with local PostgreSQL and Redis and a controlled planner. PLAYWRIGHT_BROWSERS_PATH=/private/tmp/krikbuzz-prose-browsers npm run test:e2e -- tests/e2e/match.spec.js --grep 'Ask|answer|voice' passed 12/12 with fixture responses including both viewports. Production build, npm run lint and git diff --check passed. Full integration/browser suites, production and paid provider checks not run for this change.

### 2026-12-27 · Production Ask release
Production readiness passed. A fresh mobile Chromium fan session checked the last three completed overs at seq 19975 against the public ball API, including every source sequence. Overs 4–6 returned 6, 8 and 11 runs for a total of 25. Editing cleared the old answer and the worst-player question requested a metric. Session refresh and sign-out passed. npm reported three moderate findings during the build. Full suites and live model accuracy were outside this smoke test.

### 2026-12-27 · Fan session persistence
npm test passed 150 cases. npm run test:integration -- tests/integration/auth.test.js tests/integration/authorization.test.js passed 6 cases with local PostgreSQL, including lifetime checks. Playwright match.spec.js with grep session|signs out passed 4 mobile and desktop cases. Lint, build and diff checks passed. Full browser and integration suites, live deployment and the original user device were not tested.

### 2026-12-27 · Reopening a tab
The first mobile check failed because the name is hidden at that width. After checking the account text and visible sign-out control, both Chromium profiles passed the close and reopen test. Vite logged local proxy connection refusals during tab startup before route mocks were registered. No production test ran.

### 2026-12-27 · Live fan session release
Readiness and mobile Chromium smoke passed. A new test fan had a signed token lifetime of 86400 seconds. Refresh, closing and reopening the tab, browser restart, authenticated Ask and cross-tab sign-out passed. npm reported three moderate vulnerabilities. No full suite rerun or 24-hour elapsed test.

### 2026-12-27 · Feed and install controls
The first lint run flagged three browser globals in the new tests. Corrected them and reran lint, build and git diff --check successfully. npm run test:e2e passed all 44 cases with local PostgreSQL, Redis and Chromium, including offline scorecard. Local preview had no horizontal overflow at 320, 390 and 1440 px. The install prompt was simulated. Actual OS installation, production and unit and integration suites were not tested for this change.

### 2026-12-27 · Mobile feed layout
npm run test:e2e passed 44/44 including the build. Lint and diff checks passed. Chromium at 320, 390 and 1440px showed no page overflow. Unit and integration suites were not rerun for the layout edits.

### 2026-12-27 · Ask and PWA fixes
npm test passed 152 cases. The focused Ask integration suite passed 12 cases after correcting a fixture that introduced unrequested filters. Chromium ran two install tests using a dismissed prompt and a separate appinstalled event. Lint passed after a browser global correction. No physical Android device was detected. The original production manifest returned application/octet-stream. Chromium reported no installability errors. Python urllib could not verify the local trust chain, while Chromium verified HTTPS.

### 2026-12-27 · Submission deployment
GitHub runs 52100481676 and 52100476607 passed. Readiness passed. Live Chromium verified the manifest MIME type, root service worker control, cached shell, PNG sizes and zero installability errors. No native event was received in headless Chromium. No Android device was available. The live answer matched all 30 deliveries through 25264. The build reported three moderate npm vulnerabilities.

### 2026-12-27 · Persistent replay
The focused replay checks passed 10/10. The full browser suite passed 52/52 via npm run test:e2e with local PostgreSQL, Redis and Chromium. Build, lint and diff checks passed. Standalone mode used a browser flag and restored storage. Physical PWA reopening was not tested.

### 2026-12-27 · Replay deployment
The production profile recovered 25369–25370 after refresh and 25371–25372 after a Chromium restart. Both recovered counts matched ordered WebSocket frames. Readiness passed. Push CI passed. PR CI initially timed out on the mobile wicket alerts test and was rerun.

The PR rerun 52101275757 passed on 5b3d09f. A second live profile restored 25428 in emulated standalone mode, recovered 25429–25431 in order and hid the install control.

### 2026-12-27 · Match catch-up
Before the change the live socket replayed 25827–25829, then delivered 25830 after sync. The feed displayed newest first. The focused browser checks passed 14/14 and the full suite passed 58/58, including tab visibility and a 251-delivery replay. Lint, build and diff checks passed. No physical device was tested.

### 2026-12-27 · Catch-up deployment
Production readiness passed. The initial smoke check read the dialog before loading finished. With an explicit wait, the live session restored 25919, replayed 25920–25923, then received 25924 live. The dialog showed the four replayed balls in order and restored the same range on refresh.

### 2026-12-27 · Catch-up visibility
All 16 focused Chromium replay and catch-up checks passed on mobile and desktop. Lint and diff checks passed. Physical device verification was unavailable.
