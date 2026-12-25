# Krikbuzz Live codebase guide

## Match initialization (M2.1)

`initializeMatch(pool, matchId)` is the match module's entry point. The current caller is `tests/integration/match-initialization.test.js`. The Express server and worker entry points will call it in later slices.

| File and function | Caller | Inputs and output | Responsibility |
|---|---|---|---|
| `apps/api/src/modules/match/service.js` — `initializeMatch` | Match initialization integration suite | PostgreSQL pool and text match ID. Resolves to `{matchId, cycleId, cycleNo, lastSeq, created}` or `null` for an unknown match. Rejects inconsistent active-cycle state, incomplete squads, a missing opening bowler, or SQL errors. | Owns the transaction, decides whether to reuse or create a cycle, and selects the opening lineup. |
| `apps/api/src/db/pool.js` — `withTransaction` | `initializeMatch`, the demo seed | Pool and async function receiving one checked-out client. Resolves to the callback result after `COMMIT` or rejects after rollback. | Keeps every query in one transaction and releases the client. |
| `apps/api/src/modules/match/repository.js` — `lockMatch` | `initializeMatch` | Transaction client and match ID → match row or `undefined`. | Locks the match row with `SELECT ... FOR UPDATE`. |
| Same repository — `findActiveCycles` | `initializeMatch` | Client and match ID → up to two scheduled or live cycle rows with `id` and `cycle_no`. | Finds the active cycle and gives the service enough information to reject duplicate or mismatched state. |
| Same repository — `listSquadPlayers` | `initializeMatch` when creating a cycle | Client and team UUIDs → player IDs, team IDs, and roles ordered by player UUID. | Supplies the deterministic lineup and the roster for stat rows. |
| Same repository — `insertCycle` | `initializeMatch` when creating a cycle | Client plus `cycleId`, `matchId`, and decimal `firstSeq` → inserted cycle ID and number. | Allocates the next cycle number and inserts a live cycle starting in innings 1. |
| Same repository — `insertInnings` | `initializeMatch` when creating a cycle | Client plus cycle, team, striker, non-striker, and bowler IDs → completion. | Creates a live first innings and scheduled second innings with batting and bowling teams reversed. |
| Same repository — `insertOpeningOver` | `initializeMatch` when creating a cycle | Client and cycle ID → completion. | Inserts an open first over for innings 1. |
| Same repository — `insertPlayerStats` | `initializeMatch` when creating a cycle | Client, cycle ID, and all squad player UUIDs → completion. | Inserts zero-initialized player stats for both innings in one statement. |
| Same repository — `activateMatch` | `initializeMatch` when creating a cycle | Client, match ID, and cycle ID → completion. | Updates the match's current-cycle pointer, status, and timestamp while preserving `last_seq`. |
| `database/seeds/demo.js` — `fixtureId` and the seed script | `npm run db:seed`, initialization integration suite | Local database configuration and built-in fixture keys → stable team/player UUIDs and a scheduled `demo` row. | Supplies the synthetic squads. The seed preserves existing match state on a rerun. |

### Execution flow

1. `initializeMatch` enters `withTransaction` and calls `lockMatch` before inspecting cycles. Two callers targeting the same match serialize on that row. The second sees the first caller's committed state.
2. An existing scheduled or live cycle is returned with `created: false` when it matches the active pointer. A missing match returns `null`. An inconsistent active pointer or duplicate active cycles raises an error.
3. For a new cycle, the service loads both 11-player squads. The home team bats first. Its first two UUID-ordered players open, and the first away player with role `bowler` bowls. The cycle's `first_seq` is `last_seq + 1`, calculated with `BigInt`. The return field `lastSeq` is a decimal string.
4. The repository inserts the cycle, both innings, the opening over, and stats, then updates the match pointer. The second innings stays scheduled with player positions unset. The innings and over sequence fields are populated when deliveries exist.
5. `withTransaction` commits all changes together. A failure at any point rolls back the cycle, innings, over, stats, and pointer. The tests inject a real PostgreSQL trigger failure at the pointer update to verify rollback after the earlier inserts.

## Pure delivery scoring (M2.2)

The scorer is in `apps/api/src/modules/match/scoring.js`. Its current caller is `tests/unit/scoring.test.js`. M2.3 adapts locked database rows to this interface.

| Function | Caller | Inputs and output | Responsibility |
|---|---|---|---|
| `scoreDelivery(currentState, deliveryInput)` | Scoring unit tests | Innings, over, rosters, and one credited delivery → `{ball, deltas, nextState, overCompleted, inningsCompleted}`. | Parses inputs, calculates run and wicket credits, determines strike and completion, and returns new state. |
| `validateState(state)` | `scoreDelivery` | Parsed current state → completes or throws `RangeError`. | Confirms that the innings and over accept a delivery, their counters agree, and the active players are eligible from the supplied squads. |
| `validateDelivery(innings, over, delivery, legal, totalRuns)` | `scoreDelivery` | Parsed state and delivery plus derived legal-ball increment and total runs → completes or throws `RangeError`. | Rejects wrong participants, conflicting runs or wicket fields, invalid boundary or chase credits, and values that exceed storage limits. |

### Input and output contract

- `currentState.battingOrder` and `bowlingSquad` contain 11 distinct UUIDs each with no shared members. The batting roster is in batting order. The bowling roster order is immaterial to the scorer.
- `currentState.innings` contains `number`, `status`, `runs`, `extras`, `wickets`, `legalBalls`, `target`, `strikerId`, `nonStrikerId`, `bowlerId`, `nextBatterIndex`, and `freeHitPending`. Supply `target: null` for innings 1 and a positive target for innings 2. `nextBatterIndex` is zero-based. It starts at `2` with the openers at the crease.
- `currentState.over` contains `number`, `status`, `runs`, `legalBalls`, and `deliveries`. `deliveries` is the number of existing deliveries in this over, including illegal ones. An empty over starts `open`. Its first delivery moves it to `locked`.
- `deliveryInput` contains `batterId`, `nonStrikerId`, `bowlerId`, `batRuns`, `extraRuns`, `extraType`, and optionally `boundary` and `wicket`. `extraType` is `none`, `wide`, `no_ball`, `byes`, or `leg_byes`. `extraRuns` includes the automatic penalty. Use `boundary: 4` or `6` only when the official credit includes that boundary allowance. A `wicket` is `{type, batterId}` for a striker dismissed `bowled` or `caught`. Omit optional fields or use `null` when absent.
- `ball` contains camelCase equivalents of the delivery facts in `balls`. Its `deliveryInOver` increments for every delivery and `legalBallNo` advances only on legal deliveries. `deltas.innings` and `deltas.over` are counter increments. `deltas.playerStats` contains two `playerId`-keyed updates with additive counters and `isOut: true` when the striker is dismissed. `nextState` is a fresh snapshot with updated positions, scores, and free-hit state. Shape errors are `ZodError`s.

### Worked examples

| Delivery or series | Result |
|---|---|
| Boundary four, penalty-wide, single | Six runs, one extra, three deliveries, and two legal balls. The single rotates strike. |
| Wide plus one completed run | Two extras and two runs conceded. The delivery position advances, the legal-ball number stays put, and the completed run rotates strike. |
| No-ball hit for six | Seven total runs, six batter runs, one extra, and seven conceded. The batter gets a six and a ball faced. The next delivery is a free hit. |
| Three byes | Three extras, one legal ball, and zero runs conceded by the bowler. Strike rotates. |
| Single on the sixth legal ball | The running single and the end-of-over change of ends cancel each other, so the same batter faces the next over. |
| Striker caught on the sixth legal ball | The replacement takes the striker's end before the over-end swap. The surviving batter faces the next over if the innings continues. |

### Limits and persistence handoff

The scorer accepts final credited outcomes. It does not adjudicate no-ball or wide calls, leg-bye eligibility, catches, or the timing of an attempted winning run. It counts a ball faced on every legal delivery and on a no-ball with bat runs. The project's dot statistic counts legal deliveries with zero **team** runs, including scoreless wickets. Byes and leg-byes therefore add no dot even though the bowler concedes zero. This measures team scoring pressure. Some scorebooks use a dot in the bowling analysis for byes and leg-byes. [Cricket NSW scoring guide](https://nswcusa.cricketnsw.com.au/app/uploads/2020/05/A-QUICK-GUIDE-TO-CRICKET-SCORING.pdf).

Pending free hits survive wides and repeated no-balls. The next legal delivery consumes the free hit, including when it is the sixth legal ball. The scorer accepts a pending flag on a restored innings snapshot even if the current over is empty, since the flag's source is the innings history. The supported wickets remain only `bowled` and `caught` on a legal delivery with no pending free hit. A chase ends at its target, with a full boundary allowance when the chase is still live at the boundary. [ICC T20I playing conditions, clause 21.19](https://images.icc-cricket.com/image/upload/prd/rz8dfczzfiwa0pwzmcs3.pdf#page=36), [MCC Laws of Cricket](https://www.lords.org/getmedia/a4ef9f77-2a25-4f5b-a286-4601f08e6334/Laws-of-Cricket-2017-Code-4th-Edition-%282026%29_5.pdf).

A no-ball with byes or leg-byes would require two extra classifications, which the `balls.extra_type` column cannot represent. Mixed extras, run-outs, other dismissal types, overthrows, short runs, and independent penalty awards are outside this model. Boundary credit and free-hit state have no dedicated columns and can be stored in the existing post-ball `event_payload` for replay and restart.

Write the top-level boolean `balls.event_payload.freeHitPending` on every committed delivery using `result.nextState.innings.freeHitPending`. It describes the **next** delivery. Restore it from the highest-sequence committed ball in the same match, cycle, and innings, across all overs. Initialize it to `false` when that innings has no deliveries. A missing or non-boolean field on an existing ball is incomplete persisted state. The scorer's unit suite verifies that a boolean from this payload can initialize an empty over. The delivery integration suite checks restoration using a fresh connection pool.

M2.3 must load the current cycle, innings, over, roster and player eligibility under the match lock. It must recover the over's previous delivery position and pending free-hit state, then call the scorer. Only the transaction allocates `matches.last_seq + 1`. It must commit the ball, canonical replay payload, counter changes, state transitions, and outbox together. The caller selects the next bowler, creates the next over, closes partial overs, handles the innings switch or match result, and supplies any upcoming chase target. The scorer reports a partial over as incomplete even when the innings is finished.

## M2.3 — follow one delivery

1. In `match/service.js`, `advanceDelivery` calls `initializeLockedMatch` inside the same transaction as the ball. The second writer waits at the match row before reading the next batter or sequence. An unsafe JSON sequence aborts the transaction.
2. In `delivery-repository.js`, `lockPlayingState` reads the current innings, over and latest delivery. In `delivery.js`, `hydrate` restores delivery position and free-hit state. The chooser gets a copy. `scoreDelivery` validates the outcome against the original state.
3. `makeEvent` freezes the post-ball score for replay. `insertBall`, `saveInnings`, `saveOver` and `applyStats` persist the same result. The first wide locks predictions even though the legal ball count stays at zero.
4. `transition` uses `selectBowler`, `insertOpeningOver` in repository.js, `startChase` and `finishCycle` at boundaries. The target is one more than the first innings score. `determineWinner` compares the chase with that target.
5. `advanceCursor` saves the new sequence. `enqueueBall` stores the same event for later publication. A failure here rolls back every earlier write. Show the deferred-trigger case in delivery.test.js to demonstrate the retry.

Walkthrough questions: Why lock before choosing? Why does a wide lock the over? Where does a free hit survive a restart? How does a tie differ from an unfinished cycle? What happens if the final outbox write fails?

## M2.4 — where a ball comes from and how to read it

Start the API and the separate `npm run dev:sim` command from the README. Watch `lastSeq` in GET /api/matches/demo and then fetch /api/matches/demo/balls?since=1. Stop and restart the timer. Follow the sequence across the restart.

| File | Function and responsibility |
|---|---|
| package.json, .env.example, config.js, apps/api/src/simulator.js | dev:sim starts one worker. readConfig defaults SIM_INTERVAL_MS to 2000 and caps the effective interval at 2750. The simulator uses that same cap at the default cadence before an over starts. The entry point closes the pool on shutdown. |
| modules/match/simulator.js | tryLead obtains a PostgreSQL session lock. runSimulator awaits one delivery and sleeps until the next tick. A missed deadline skips the catch-up burst. A failed tick releases ownership and retries with backoff. |
| delivery.js and generator.js | commitDelivery hands chooseDelivery a copy of the locked state and its cycle and sequence. M4 replaced the public hash with a private random draw. The scorer checks it against the original lineup and rules. |
| app.js and modules/match/routes.js | createMatchRouter mounts guest endpoints and runs authenticate then requireRole for the admin action. historyChunks writes one JSON array in pages with stream backpressure. |
| modules/match/reads.js | readMatches joins the active innings and teams. toSnapshot formats overs and rates. readBalls reads stored payloads after the cursor through a fixed checkpoint. |
| tests/unit/config.test.js, tests/unit/simulator.test.js, tests/integration/simulator.test.js and match-rest.test.js | Exercise interval validation, free hits and chases, clock and lock failure, HTTP permissions, historical accuracy and concurrent reads. |

Walkthrough prompts: What makes a committed ball reproducible? Which lock prevents two timers? What serializes an admin with a tick? Why can the last ball and live innings differ? How does a slow reader avoid holding a connection?

## M3 — from a committed ball to the browser

Run the API, simulator and `npm run dev:outbox` in separate terminals. Connect to `ws://127.0.0.1:3000/ws?matchId=demo&since=0`. Save the last processed ball sequence. Disconnect, wait for deliveries and reconnect with that value. The first replayed ball should be the next sequence.

| File | What to follow |
|---|---|
| apps/api/src/outbox.js | The worker opens a pool and Redis publisher. Its shutdown signal stops the loop. |
| realtime/outbox.js | claim locks due rows and records a lease. dispatchBatch publishes outside that statement and acknowledges only its own token. runDispatcher polls without overlapping batches. |
| config.js and server.js | APP_ORIGIN sets the frontend origin. The HTTP server shares its port with the hub. A dedicated Redis subscriber keeps subscription mode separate from readiness pings. |
| realtime/hub.js | attachRealtime validates upgrades, registers match rooms, handles Redis reconnects and checks heartbeats. A ball notification wakes the room. |
| realtime/replay.js | wake coordinates catch-up. pump separates live clients from historical readers. replayHistory and the live path each share one in-flight page. sendPage checks sequence before sending. send limits socket buffering. A client that falls behind can reconnect from its last applied sequence. |
| tests/unit/replay.test.js | Controlled database reads exercise arrivals during replay, gap recovery, invalid upgrades and cleanup. |
| tests/integration/outbox.test.js and realtime.test.js | The first suite tests lease ownership and retries. The second uses actual WebSockets and includes a lost acknowledgment, reconnect, and a 50-client measurement. |
| package.json, apps/api/package.json, package-lock.json and .github/workflows/ci.yml | The scripts start the worker and load run. The API depends on ws. CI starts a dedicated Redis service for integration tests. |

Walkthrough prompts: Why can a publish repeat? What if Redis loses the last message? Why does a future cursor fail? Where does the hub check slow clients? Which clock measures latency?

## M4 — predict a future over

Read `predictionOver` and `cycleId` from the match snapshot. As a fan, submit the innings, over and bucket. Watch the over lock and then check your prediction and the leaderboard. A first-ball wide locks the window but leaves the legal count unchanged.

| File | What to follow |
|---|---|
| app.js and modules/predictions/routes.js | createPredictionRouter validates the body, checks the fan role on private routes and returns 409 for stale, closed or duplicate guesses. |
| predictions/service.js | submitPrediction takes the same match lock as scoring. settleOver cancels partials and awards points before the delivery commits. |
| predictions/repository.js | lockWindow checks the live innings and open row. insertPrediction uses the unique constraint. readPredictions filters by user. readLeaderboard computes dense ranks. scorePredictions updates pending rows once. cancelRemaining closes future windows. enqueueLeaderboard records the public snapshot at the ball sequence. |
| predictions/rules.js | bucketForRuns uses the total including extras. predictionPoints maps the distance between buckets to 10, 3 or 0. |
| match/delivery.js, repository.js and reads.js | transition opens the next over on the first delivery and checks again at completion to support older matches. insertOpeningOver tolerates an existing row. readMatches reports the open over at the same checkpoint as the score. |
| match/simulator.js and generator.js | runSimulator gives a new cycle an opening tick. chooseDelivery uses server-side random bytes. fromDraw maps the draw to a valid outcome. |
| tests/unit/predictions.test.js and tests/integration/predictions.test.js | Check scoring boundaries, permissions and transaction races. Updated delivery and simulator tests verify the extra window and ownership. |

Walkthrough prompts: Why lock the match before checking the over? What prevents edits? How do extras change a bucket? Why cancel a partial over? How does rollback protect the leaderboard?

## M5 — follow a chat request

A fan submits text. The API checks the match, reserves one attempt in Redis and asks the moderator. An approval reaches a second match check and a database transaction. A guest can retrieve the same approved message after reconnecting.

| File | What to follow |
|---|---|
| app.js and server.js | createApp mounts createChatRouter. The server supplies a shared Redis connection and createModerator. |
| modules/chat/validation.js and routes.js | parseMessage validates text and pageSchema bounds history requests. The router maps abuse to 422, the limit to 429, and dependency failures to 503. |
| modules/chat/rate-limit.js | chatAttempt runs one Redis script to expire old entries and count and record new attempts. Each attempt has its own ID, even within one millisecond. |
| services/ai.js | createModerator submits untrusted text as a user message and accepts a single boolean decision. It rejects malformed or incomplete output. |
| modules/chat/service.js | submitMessage keeps the network call outside the transaction and rechecks the cycle under the match lock. |
| modules/chat/repository.js | insertMessage writes the public payload and pending outbox row together. readMessages resolves the cursor inside PostgreSQL, preserving microsecond ordering. |
| tests/unit/chat.test.js, tests/unit/sarvam.test.js and tests/integration/chat.test.js | Check input validation, rate responses, provider parsing, and concurrent requests against real test databases. |

Walkthrough prompts: Why count rejected attempts? Why use Redis time? What happens to a slow approval at rollover? How does a guest recover chat history? Which failures prevent publication?

## M6 — grounded commentary and questions

| File | What to follow |
|---|---|
| apps/api/src/ai-worker.js and package.json | dev:ai starts a separate worker only with configured Sarvam and Redis. It drains work before shutdown. |
| modules/commentary/worker.js | startCommentary configures BullMQ. nextBatch finds the oldest missing line for a match. A recurring check recovers work after a restart. |
| modules/commentary/service.js | processBatch reads committed facts, checks sequence and style, then uses render and save to persist verified text and notification together. A slow provider holds no score lock. |
| modules/commentary/routes.js and realtime/hub.js | A guest can fetch late lines by ball sequence and merge WebSocket commentary by ballSeq. A line never advances the ball cursor. |
| modules/ask/routes.js and service.js | The fan route validates the question. askMatch captures the checkpoint, checks the shared Redis limit and invokes the planner before reading the pinned history. |
| modules/ask/plan.js and answers.js | planSchema limits tools and filters. answerPlan selects recorded balls. stats computes values and includes source sequences. deliveries returns bounded facts. |
| services/ai.js, app.js and server.js | activeAiBackend selects the explicitly configured transport. complete sends JSON requests with a timeout and rejects redirects. Local inference receives a JSON schema. createPlanner restricts its local roster context to player names mentioned in the question. createGenerator requests one style per ball in sequence order. The app wires provider functions to routes. |
| tests/unit/ask.test.js, sarvam.test.js and tests/integration/ask.test.js, commentary.test.js | Fixtures test planning and styles without provider traffic. The integration suite also exercises real queue retry and database recovery. |

Walkthrough prompts: Where is the checkpoint captured? What prevents arbitrary SQL? How does a tied score appear? Why can scoring continue during a provider delay? How do late lines survive a reconnect?

The M6 retry path starts in `services/ai.js` where complete preserves HTTP status and Retry-After. In `commentary/worker.js`, recordFailure increments the persistent counter in `database/migrations/0002_commentary_attempts.sql`. Both nextBatch and pending skip exhausted or deferred deliveries. The queue-wide Redis pause handles credential rejection and rate limits. The migration runner's integration test verifies both migrations.

## M7 — browser match centre

| File | What to follow |
|---|---|
| apps/web/src/main.jsx and App.jsx | QueryClientProvider supplies the cache. App owns the in-memory session and match choice. MatchCentre selects the visible panel. |
| apps/web/src/api.js | request builds JSON requests and exposes a safe message on errors. |
| apps/web/src/useMatch.js | useMatch combines REST resources with useStream. acceptBall checks contiguity. mergeHistory deduplicates recent pages. mergeSnapshot avoids rewinding the score. Reconnect uses the last applied cursor. load retries failed feed pages and checks late commentary across the retained window. |
| apps/web/src/Score.jsx | Scoreboard shows rates and an admin action. Feed displays delivery facts with late lines. Scorecard calculates strike rate and economy from persisted counters. |
| apps/web/src/Fan.jsx | PredictionChoices holds a draft for one cycle, innings and over. FanPanel submits only after confirmation. Prediction compares each guess with actual runs and totals the points. Rankings shows the shared standings. |
| apps/web/src/useMatch.js | A finished snapshot prompts a fresh read each second until a new cycle opens. This exposes the opening over even when the cursor has yet to advance. |
| apps/web/src/styles.css | Responsive score header, keyboard focus, feed, tables and mobile navigation. |
| modules/match/reads.js and routes.js | readScorecard joins the active cycle, player figures and teams. historyChunks respects an optional inclusive upper sequence. |
| tests/unit/web-match.test.js and tests/integration/match-rest.test.js | Check ordered state merges, older pages and scorecard data. |
| playwright.config.js and tests/e2e | match.spec.js drives fixtures and live.spec.js starts an isolated API and proxy. CI installs Chromium. Root and web package manifests supply Vite, React Query and Playwright. |

Walkthrough prompts: Why keep a separate socket cursor? How do guests recover missed messages? What happens on a stale snapshot? Where are private account details stored? Which tests connect to real services?

## Release stack

- `Dockerfile` builds the Vite assets and packages production Node dependencies. Both application images run as non-root users.
- `compose.release.yaml` starts PostgreSQL and Redis, runs migrations and seeding once per init invocation, and then starts the API, simulator and outbox. The commentary worker is in the optional AI profile.
- `infra/nginx/default.conf` serves the built app, proxies API calls and forwards WebSocket upgrades. `tests/load/release-smoke.js` verifies the public paths against an isolated loopback stack.
- `compose.g1.yaml` starts two API containers on the same network. The Nginx upstream refreshes the service addresses through Docker DNS. Each hub uses its own Redis subscriber and reads ordered replay from shared PostgreSQL.

## G2 innings highlights

- `enqueueSummary` writes an internal outbox request with the final sequence in the scoring transaction. The broadcast dispatcher and the AI worker claim different event types.
- `processSummary` reads the completed innings at that sequence. Sarvam chooses three distinct verified candidate IDs. PostgreSQL persists the selected facts and a notification together. Invalid selections retry before the labeled fallback.
- The public summaries route returns the active and preceding cycle's highlights. The scorecard refreshes on summary events and reconnect and shows the source ball sequences.

## Offline scorecard

- The web build emits a versioned service worker that precaches app assets. It leaves API traffic to the network.
- The scorecard query includes the sequence from the same database snapshot. Opening Scorecard saves a public snapshot with that sequence. A cold offline visit reads the snapshot into a read-only scorecard. An already-open match retains its normal reconnect cursor.

## Wicket alerts

- The signed-in fan opts in to one browser subscription on the demo match. The API records ownership and the opt-in sequence.
- A committed wicket writes an internal outbox request. The push worker expands it into per-device deliveries, checks ownership and activity, and uses the provider only while the alert is fresh.
- The production service worker reuses a per-wicket notification tag without re-alerting and opens the match when a fan taps an alert.

## Voice Ask

`VoiceQuestion` manages browser recognition, cancellation and cleanup. It sets the existing question field after a final transcript. `FanPanel` sends the edited text through the same authenticated Ask route and renders the existing evidence response.
