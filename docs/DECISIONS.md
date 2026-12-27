# Decision log

- Locked: React/Vite, JavaScript ESM, Node/Express, PostgreSQL via pg, native ws, Redis/BullMQ, Sarvam AI, Docker/AWS.
- Stage 0 defaults: Node 24, Express 5, Vite 7, React 19, Tailwind 4; local loopback only, Postgres 17 and Redis 7 images, readiness separate from exact health response. Version selections are implementation defaults, not organizer requirements.
- Stage 0 uses explicit JS ESM code, no ORM and no TypeScript.
- Pending: organizer exact payload schemas, first-over window, partial-over scoring, provider quota, deployment domain and actual infrastructure limits. See master spec.

## Stage 1 database and fixture

- **Owner-approved scope.** Migration and demo seeding are the first slice. Authentication and admin provisioning follow owner review. The future admin command will use explicit credentials and preserve existing admin credentials on repeat.
- **Canonical accounts.** PostgreSQL rejects noncanonical email and independently enforces uniqueness on the stored value. Future signup can rely on a single database constraint for races. Direct inserts must already be normalized.
- **Safe fixture.** Stable UUIDs and a single insert-only transaction preserve an existing match and its cycle pointer. The first cycle and business rules belong to the scoring milestone. A fixture name held by a different ID causes a rollback when inserting a missing row.
- **Initial indexes.** Use key-backed indexes and five access-path indexes for delivery ranges, predictions, chat, and unpublished outbox work. Add player-specific and other foreign-key indexes when queries justify their write cost. Chat's composite foreign key already implies match existence.
- **Integration isolation.** Require `TEST_DATABASE_URL` for `krikbuzz_test` and use fresh per-test schemas. CI is configured with a disposable PostgreSQL 17 service. Local verification used a disposable equivalent. Hosted CI execution is pending.

## Stage 1 authentication

- Signup assigns `fan` and rejects a submitted role with `400`. Concurrent signup uses `ON CONFLICT ON CONSTRAINT users_email_key DO NOTHING` and maps the losing insert to `409`. Login returns one generic credential error. Passwords are bounded in UTF-8 bytes and hashed asynchronously with bcrypt cost 12. Benchmark the cost on the deployment host.
- Tokens use HS256, a UUID subject, service issuer and audience, and a required expiry. The default TTL is one hour. Startup requires a base64url secret generated from at least 32 random bytes. Protected requests fetch the current account role from PostgreSQL. `fan` and `admin` guards currently require an exact role match.
- Provision admins with the explicit environment-driven CLI. An existing admin is preserved, including its hash, even when new password input is supplied. An existing fan email is a collision and exits with an error. Auth request throttling and frontend token storage remain deferred before public exposure.

## Deferred scoring and prediction invariants

- M2 allocates `matches.last_seq + 1` under a match-row lock for every committed delivery, including wides and no-balls. The sequence continues across cycle changes and restarts and rolls back on transaction failure. Timer and admin simulation use the same engine and lock. Only legal deliveries consume the legal-ball quota, and the engine owns strike changes, innings and chase completion, player eligibility, and score projections.
- Write the ball and immutable post-delivery payload, score projections, over and cycle updates, and outbox events in one transaction. Keep network activity outside it. Replay uses committed ball sequence order, validates safe JSON integers, and deduplicates retries.
- M4 accepts one prediction per fan, cycle, innings, and over. The transaction locks match, cycle/innings, and over in that order, rechecks the active cycle and open window, and relies on the unique key for duplicates. The first delivery locks the over even when illegal. Score pending predictions once using 10/3/0 points and total over runs including extras.
- First-over timing, partial-over cancellation or scoring, free-hit policy, and organizer payload details remain open. The initial schema stores valid row values. The engine and its transaction tests will enforce these cross-row and timing rules.

## M2.1 match initialization

- Use the match row as the concurrency boundary. Inspect scheduled and live cycles inside the match lock and refuse inconsistent existing state. A completed cycle can be followed by a higher cycle number under the same stable match ID.
- Initialize both innings and their zeroed player stats. The first innings is live with one open over. The second is scheduled with player positions unset. Start the cycle at the next sequence while leaving `matches.last_seq` unchanged. Use a decimal string for the internal result and `BigInt` for arithmetic.
- Use the existing synthetic 11-player squads. The home team bats first, with its first two players in UUID order. The away team's first `bowler` in that order opens. The seed IDs encode the demo fixture order. A match with incomplete squads or without an away bowler fails before any writes. No migration is required for this fixture policy.
- The service remains an internal module. Future simulator and admin entry points must take the same match-row lock when mutating match state. First-over prediction timing and settlement remain with the later prediction slice.

## M2.2 pure scoring

- The scorer works with a snapshot, one credited delivery and two explicit squads. It keeps delivery position, legal-ball number, and match sequence separate. Match sequence allocation remains with M2.3.
- Use explicit four/six boundary markers so all-run fours and sixes do not inflate batter boundary counters. Credit bat runs, wides, and no-ball penalties to bowling figures. Count legal balls and no-balls with bat runs as batter balls faced. Use completed-run parity and the completed-over change of ends to position the batters.
- Support `bowled` and `caught` striker dismissals on legal, non-free-hit deliveries. M2.3 must hydrate and persist the pending free-hit flag, along with the boundary marker for later replay and reconstruction. The existing post-ball JSON payload can carry those fields. The scalar extra type cannot faithfully distinguish no-ball with byes or leg-byes, so those outcomes are rejected.
- End innings on 120 legal balls, ten wickets, or a successful chase. Partial-over closure, next bowler selection, target setup, match result, delivery writes and the outbox belong to M2.3. The scorer reports completion flags without writing those transitions.
- Free-hit eligibility is innings state. A new over may accept a restored pending flag with zero deliveries, and a legal sixth ball still consumes a free hit. M2.3 must write the top-level post-ball boolean `event_payload.freeHitPending` and restore it from the latest committed ball in the same cycle and innings, regardless of over. `dots` continues to measure legal zero-team-run deliveries, including scoreless wickets.

## Autonomous development setup

- The owner granted standing authority for bounded milestones, isolated worktrees, native delegation, private feature branches and PRs, and merges after independent review and required CI. The current setup stops at final readiness review. Reserved actions still need explicit approval under AGENTS.md.
- Use the repository-scoped Codex configuration and three custom roles. For a client without named-role selection, supply the role instructions on spawn. Root and agents share the native session permission ceiling. Use a separate read-only session when enforcing reviewer write isolation.
- Root enforces the required Foundation check and independent review on the exact head while GitHub protection APIs are unavailable for the private repository's current plan. Owner action is required to enable server-side protection and configure a least-privilege identity. Keep the repo private.

## M2.3 — transaction and transitions

- The timer and admin action will supply a synchronous delivery chooser. The service selects players and allocates the match sequence under one row lock. This serializes writers per match and keeps the outbox atomic. A stalled chooser would delay both writers.
- Rotate four seeded specialists and one all-rounder in stable squad order to cover 20 overs. Cancel incomplete final overs provisionally. Prediction settlement belongs to M4. A tie has a completed cycle and a null winner. The next call starts a new cycle and preserves the cursor.
- Store the pre-commit application timestamp in the event and ball for replay consistency. It is an approximation for latency measurement. Ball publication belongs to M3. Organizer payload and prediction policy details remain provisional.

## M2.4 — standalone simulator and reads

- The standalone simulator holds one PostgreSQL session advisory lock per schema for demo. Its transaction uses that same connection. Losing the session loses leadership. An admin can add a delivery concurrently through the match row lock. A second click creates another delivery.
- Outcomes derive from the cycle UUID and persistent sequence. This makes retries reproducible and simulation predictable. The demo includes limited extras and dismissals. Prediction fairness and the first-over window need attention in M4.
- Guest snapshots use one join over current state. REST replay captures an upper sequence and reads immutable pages of 250. This bounds server memory per page while permitting full catch-up. A guest requesting the entire archive pays for the transfer. A gap interrupts the response.
- No official fixture schema was present. Simulation accepts no supplied outcome. Success returns the committed event directly. Supplementary snapshot fields and empty-body policy are provisional.

## M3 — delivery and replay

Redis signals that a match changed. The API reads PostgreSQL for ordered delivery, even for live clients. The extra query protects against duplicate and out-of-order notifications. Periodic reconciliation covers the final missed publish. A shared channel carries match IDs and the hub filters local rooms. Non-ball events use event IDs and require separate history on reconnect. The dispatcher leases batches for 15 seconds and bounds retries at 32 seconds. An ambiguous failure after publish can cause a duplicate notification.

## M4 — prediction windows

- The first over opens at initialization. The simulator gives a newly created cycle a tick before play. Other overs open on the preceding over's first delivery. A manual admin delivery can shorten the window. Lock at the first delivery, including a wide or no-ball. The optional cycle ID protects against stale submissions when supplied.
- Cancel incomplete or unplayed overs without points. Rank only scored predictions by total points with dense ties and a stable user ID order. Store actual buckets on completed overs, even without guesses. Broadcast a leaderboard snapshot only when points settle.
- Replace the public cursor hash with fresh server-side random bytes. Unit tests supply explicit draws. A rolled-back delivery may draw again. A committed ball is the authoritative record. The opening window and partial cancellation remain provisional pending organizer confirmation.

## M5 — chat

- Charge valid fan attempts on a live match before moderation, including blocked and unavailable results. Redis TIME and a sorted set keep the ten-second window shared across workers. Reject the sixth attempt with a rounded-up Retry-After value. Redis failure prevents a write.
- Keep the model call outside the match transaction. Use a three-second limit, one request per admitted attempt and strict JSON validation. Only a true decision can persist. Verify the cycle again under lock after the provider returns. A delayed decision cannot cross a rollover.
- History is match-wide, newest first. A message UUID anchors the next page. PostgreSQL compares timestamps and IDs without reducing timestamp precision. The provisional default is 30 messages.
- The adapter uses the [Sarvam Chat Completions API](https://docs.sarvam.ai/api/token-factory/chat-completions). Default example model sarvam-105b-conversations, V2 endpoint, JSON mode. The account quota, model access, price and real moderation accuracy remain unverified.

## M6 — evidence and commentary

- Treat each committed ball without a commentary row as a durable request. A BullMQ scheduler checks for pending work each second. One worker slot processes batches of at most two from the same innings. A lone ball waits up to 2.5 seconds plus scheduling delay unless it finishes the innings. The pending query can become expensive over a long archive. A failed batch uses a shared cooldown and remains recoverable.
- The provider selects a style per sequence. The server renders the facts and commits each line with a notification. The primary key prevents duplicate lines. An unavailable provider leaves the ball pending.
- Pin public roster, cycle and sequence before planning. The plan selects a bounded calculation, and the server constructs the answer. Refuse missing or unsupported evidence. The 320-ball cap follows the simulator's two-extra limit over 40 overs. A larger imported cycle needs a separate query policy.
- The current Ask limit is ten valid requests per fan per minute. Provider access and quota remain open. The model may misunderstand intent even when the calculation is correct.

M6 review changed retry handling. Migration 0002 records failures per delivery independently of BullMQ job identity. Three ordinary failures exhaust automatic retries for those deliveries. They remain pending for operator investigation while later balls can proceed. A 401 or 403 pauses the queue until an operator restores access and clears the pause. A 429 honors Retry-After or waits a minute. The pause is shared in Redis. Cross-innings evidence now uses each innings' actual over range.

## M7 — web client

Keep the session in memory. Use one socket per watched match and TanStack Query for server snapshots. Refresh using the last processed ball sequence and keep the score visible during outages. The feed is bounded to 250 deliveries. The API permits an inclusive upper bound for older pages. Use the existing Vite 7 version at root and workspace so the React plugin loads the same major version in development. Chromium tests exercise both fixture and real local paths. Production performance and actual provider behavior remain unverified.

## Autonomous workflow update

The earlier workflow used up to two concurrent subagents. The current workflow uses the root as Primary Developer with one Independent Reviewer. Default to GPT-6.2 Sol with medium reasoning, and escalate genuinely complex work to Astra/high. The root runs automated QA. Preserve independent review and exact-head CI.

## Prediction feedback

Use the three-second target between overs, innings and cycles for the default two-second simulator. Keep faster test intervals. The live clock continues while a fan reviews a choice. The first delivery still closes the window. A new cycle, innings or over clears the draft. Only completed predictions show actual runs, including extras. The table and total cover the current cycle.

## Live Sarvam smoke

Use a finite request cap and an isolated demo fixture for provider checks. Continuous commentary and public AI usage require a separately approved quota and spending limit.

Rehearse Ask with “What is the current match score in runs and wickets?” A shorter score question returned an unsupported answer in one browser run. Keep planner validation in place and record refusals during rehearsal.

## Organizer cadence

The brief requires a ball at least every three seconds. Schedule a maximum live tick of 2750 ms to allow for timing variation. Keep default ordinary deliveries at 2000 ms. Give the extra time at over, innings and cycle boundaries and retain the existing first-delivery lock.

## Release stack

Keep development Compose separate. The release profile publishes Nginx on loopback, uses one init job before the application starts, and keeps storage and workers on the Compose network. Only API containers opt into a non-loopback Node bind. The AI profile requires explicit enablement. Use the same release stack for G1.

G1 scales the stateless API service via a Compose overlay. Nginx re-resolves the upstream through Docker DNS and uses a bounded connect timeout while a stopped address is still cached.

G2 stores one durable internal outbox request per newly completed innings. The summary worker processes one request per batch. On the third failed selection, or a provider authorization rejection, persist three verified facts labeled fallback. Keep results for readers immediately after cycle rollover.

Summary and commentary workers share a provider cooldown. A queued summary stays unclaimed while the cooldown is active.

Store one public scorecard snapshot per browser origin. Cache the versioned production shell in the service worker and keep authenticated requests and responses outside offline storage.

Wicket alerts use explicit per-browser opt-in for signed-in fans. Accept the initial Chromium FCM endpoint only. Keep request expansion and provider delivery outside the scoring transaction. Expire jobs after two minutes and retry at most twice after the first attempt.

Voice Ask defaults to en-IN and uses the browser's speech recognition service on explicit activation. Text entry remains available, with recognized text editable before the existing grounded Ask request is sent.

## Viewer-only commentary

The owner selected idle-room score updates to limit AI costs. Viewed recent deliveries use the existing Sarvam generator, with Redis leases shared by API replicas. The worker also resolves stale history and exhausted retry rows to labeled score updates. In viewer-only mode innings highlights use the deterministic evidence candidates. Chat moderation and Ask still call Sarvam on demand. The default remains continuous for existing deployments. Viewer-only mode gives up every-ball AI coverage and does not enforce a monetary cap.

The capped real request showed that the current two-ball prompt uses substantially more input than the earlier compact-prompt planning assumption. Estimate continuous watched commentary from measured payload sizes and observed watch time.

## ₹500 Sarvam application budget

Atomically reserve the estimated upper bound in one durable PostgreSQL row before calling Sarvam from any API replica or worker. Reconcile against reported tokens under the configured model ceilings only when usage is valid. Retain the reservation when billing is uncertain and give no cache discount. Do not reset across deployments or include earlier smoke calls. The provider's account balance is a separate control.


### Commentary prose revision

Keep the recorded outcome as the closing phrase and restrict accepted words to the delivery facts and simple connectors. This check does not prove every word is used in its intended context.


### Commentary lookahead

The simulator leader projects deliveries with the normal scoring engine and rotation, then prepares commentary asynchronously. It freezes each batch at its first delivery and invalidates buffered plans on sequence or cycle changes. It stops planning at innings boundaries. Fresh starts, inactive rooms, delayed batches and rejected lines use score updates to preserve cadence. Prepared notes are committed with the scored ball and replay from the same stored event.

In viewer-only lookahead mode, a viewer lease is required before starting a new provider request. Accepted commentary that is already buffered is still used after the last viewer leaves. Deliveries without a prepared AI line use deterministic score updates.


### Ask, session and branding

Store the existing bearer session in sessionStorage so reloads retain it in the same tab. Clear it on sign-out, expired reloads and a 401 for the active token. The API remains responsible for token and role verification. Update only the two fixture team names and short names on reseed.

Ask ranking follow-up: best or worst without a metric now requests clarification. Fewest runs uses committed deliveries and includes only batters who faced at least one ball. All eight Ask integration tests passed. Pending deployment.

"Last N overs" means the last N completed overs of the selected innings, or the current innings by default. The answer states the sum first, then shows per-over totals and recorded delivery evidence.

### 2026-12-27 · Ask scope
A recent window means completed overs in the selected innings, including extras. Report partial availability. Compute rates over all selected legal balls. Player leaders default to the current match, team totals to the current innings unless the match is requested. Ask for a metric for subjective rankings. Validate explicit constraints after planning, without a repair call. Some unusual phrasings can still be misunderstood or refused.

### 2026-12-27 · Production Ask release
Recreated only API and web with Compose --no-deps to keep the simulator running. Saved both prior images under krikbuzz-rollback-{api,web}:before-de9f33f.

### 2026-12-27 · Fan session persistence
The production API used the one-hour default. New fan sessions default to 24 hours with FAN_JWT_TTL override. Admins keep tab storage and a one-hour default. A valid old fan session migrates on load. Persistent browser storage increases token exposure on shared devices and to same-origin scripts.

### 2026-12-27 · Reopening a tab
Verify identity in the account element because the mobile layout hides the name.

### 2026-12-27 · Live fan session release
Kept simulator and workers running and tagged previous API and web images with before-d84cba2 for rollback.

### 2026-12-27 · Feed and install controls
Track the current over independently of feed filters. Extras appear in sequence without consuming a legal slot. Highlights include boundaries and wickets. Overs and Innings show completed summaries in the loaded history. Use a browser install prompt when provided, otherwise display manual instructions.

### 2026-12-27 · Mobile feed layout
Use one swipeable filter row on phones, align score baselines, and keep Scorecard on one line at 320px.

### 2026-12-27 · Ask and PWA fixes
Count credited batting boundaries including no-balls. Use inclusive over ranges in one innings, label partial overs and refuse unavailable ranges. Capture the install event in the document head and wait for appinstalled before hiding Install.

### 2026-12-27 · Submission deployment
Verified the release archive checksum and compared built and running image IDs. Retained the previous API and web images for rollback.

### 2026-12-27 · Persistent replay
Save the cursor after React commits the feed. First visits use the snapshot. Reconnects use the saved sequence across cycle changes. Show the recovered count until the next reconnect. Reject gaps and ignore duplicates. Invalid local values use the snapshot. An explicit server rejection resets the cursor to zero.

### 2026-12-27 · Replay deployment
Replaced only the web image and saved the previous one as krikbuzz-rollback-web:before-5b3d09f.

### 2026-12-27 · Match catch-up
Pause the socket when the tab is hidden and reconnect when visible. Use a tab cursor on refresh and a shared cursor on browser reopening. Keep the most recent recovery range and page through 50 deliveries at a time, fetching older ones from the public history endpoint.

### 2026-12-27 · Catch-up deployment
Kept the API on fb4f630 and saved the prior web image as krikbuzz-rollback-web:before-5000019.

### 2026-12-27 · Catch-up visibility
Show the most recent recovery when available. Otherwise show up to 12 deliveries from the current match cycle in order.
