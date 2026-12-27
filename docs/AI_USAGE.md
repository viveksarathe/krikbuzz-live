# AI usage

Stage 0: ChatGPT/Codex generated scaffold code based on the owner's locked architecture, then executed available checks. Owner review pending. No external AI provider calls or tokens used for app features.

For Stage 1 steps 1–2, Codex drafted the owner-approved plan, wrote the database integration tests before the migration and seed, and ran them against disposable PostgreSQL. The owner approved the plan and is reviewing the implementation. This slice made no Sarvam calls.

For Stage 1 steps 3–4, Codex wrote failing signup, login, authorization, and provisioning tests before implementing the corresponding code, then ran the tests against disposable PostgreSQL. This slice did not use Sarvam.

For M2.1, Codex wrote the PostgreSQL initialization, retry, concurrency, rollover, and rollback tests, then implemented the service and its SQL queries. The product did not call an AI provider in this slice.

For M2.2, Codex wrote the scoring unit cases and verified the rules against the repository specification and the cited cricket playing conditions. The scorer has no AI dependency.

During M2.2 review, Codex reproduced the restored free-hit validation failure with a unit test and checked the free-hit and dot-stat conventions against the cited playing conditions and scoring guide.

## Autonomous setup pilot

Three native Codex agents ran concurrently against the verified M2.2 base. Architecture and implementation boundaries, independent static review, and QA coverage were separate read-only tasks. The root checked findings against source, sent a message while the architecture agent was running, and resumed the completed reviewer with a follow-up. The pilot did not implement M2.3 or call Sarvam.

## M2.3

Codex coordinated native implementation and independent QA in separate worktrees. The implementation used the existing scorer and schema. QA wrote SQL assertions and injected a commit-time failure in a disposable schema. The orchestrator integrated the tests, fixed lint, ran the suites and wrote the walkthrough. No model-provider requests were needed for scoring.

## M2.4

The implementation agent wrote the timer and generator. QA wrote HTTP cases independently in a separate worktree. The root integrated them, added configuration and multi-page coverage and checked real PostgreSQL results. The match uses deterministic local rules. No external model ran during simulation.

## M3

The implementation agent wrote the hub and replay tests. QA built a separate WebSocket harness. The independent reviewer found a live delivery delay during historical replay and a gap in crash coverage. The root integrated the dispatcher, added the fault case and ran PostgreSQL and Redis checks. No external AI service was used.

## M4

A native implementation agent wrote the prediction module. QA wrote independent PostgreSQL acceptance cases. The root integrated the windows, timer, random draws and test evidence. No model makes a scoring decision.

## M5

Codex agents implemented and tested chat with separate worktrees. The root added the Sarvam adapter and checked its request and response handling with local HTTP fixtures. The test suite uses injected moderation results. No live request, model output, quota or spending was recorded. Real moderation must be verified against the authorized account before submission.

## M6

Codex agents implemented the plan validation and evidence engine and wrote independent acceptance tests. The root integrated the [Sarvam adapter](https://docs.sarvam.ai/api/token-factory/chat-completions) and BullMQ worker. All provider decisions in the tests are controlled fixtures. The database source label in these disposable schemas exercises the production write path. No live model request, generated sample, token cost or quota was verified.

## M7

Native agents built the React data layer and independent Playwright cases. The root built the match interface, public scorecard and real local browser scenario. The browser uses fixtures for provider-dependent flows. No Sarvam call or deployment ran.

## Autonomous workflow update

The root updated the agent defaults and policy. Independent review covers the configuration diff and affected workflow. Routine QA uses local tests and CI.

## Prediction feedback

A native implementation agent handled timing and the authenticated prediction read. The root implemented the browser flow and ran verification. No live provider calls.

## Live Sarvam smoke

The owner authorized use of the configured Sarvam key for a bounded test. `sarvam-105b-conversations` handled five requests with synthetic cricket inputs. The provider reported 5,135 input tokens and 124 output tokens. No billing or quota balance was read. The continuous worker was not started.

The browser rehearsal used five further authorized requests and synthetic match data. Sarvam reported 5,136 input tokens and 99 output tokens across the rehearsal and its retry. No account billing or weekly quota percentage was verified.

The root compared the supplied organizer brief with the routes, adjusted the simulator timing and ran a 50-client loopback check. This check sent zero Sarvam requests.

The Primary Developer built and tested the isolated release stack. The AI profile remained disabled throughout the rehearsal.

The Primary Developer ran the two-replica failover check with AI disabled and no provider calls.

G2 gives Sarvam verified candidate IDs and text. The application validates the three chosen IDs and uses only its own stored candidate text and evidence. Tests use a controlled provider and made zero live calls.

The Primary Developer implemented the offline scorecard and verified it against the built app. No provider requests were needed.

The Primary Developer implemented the wicket alert workflow. Tests used a controlled push sender and did not contact an external notification service.

Voice Ask uses browser recognition with an explicit microphone click. The Krikbuzz API receives the edited text on submission. Browser tests injected a controlled recognizer and made no speech-service or Sarvam calls.

Viewer-only commentary was implemented with Codex and independently reviewed. PostgreSQL and Redis were real isolated local services. Provider responses in tests were injected fixtures. This milestone made no Sarvam calls.

The owner authorized a capped live Sarvam commentary smoke. One synthetic two-ball request used 770 input tokens and 23 output tokens, with zero cached. No fan data was sent. No provider request was made for the empty or disconnected phases.

The shared Sarvam budget covers commentary, moderation, Ask and generated highlights. No live calls were made to validate the budget change. Concurrent reservations and failure handling used an injected provider.


### Commentary prose revision

Sarvam generates commentary from compact delivery facts in the local revision. One 160-output-token probe before the prompt example returned HTTP 200, but the shot phrasing needed improvement.


### Commentary lookahead

One Sarvam request handles up to 12 delivery packets. The provider sees all packets in the request. Every accepted line is checked against its own packet for vocabulary and exact outcome, which is not a semantic proof of factual correctness. The same shared budget ledger and viewer presence checks apply. Use database source counts and ledger deltas to estimate cost per accepted line in a controlled sample.


### Ask, session and branding

Common score and player questions now select allowlisted calculations directly. Other questions still use Sarvam for the query plan only. Both routes use the same pinned committed-ball evidence and refuse unsupported calculations.

Ask ranking follow-up: best or worst without a metric now requests clarification. Fewest runs uses committed deliveries and includes only batters who faced at least one ball. All eight Ask integration tests passed. Pending deployment.

Recent-over questions can select the calculation directly without Sarvam. For less common wording the planner may select the same allowlisted calculation. The app calculates totals and evidence itself.

### 2026-12-27 · Ask planner
Codex extended the local calculation engine and tests. Sarvam receives roster indexes in place of UUIDs and selects a plan only for unresolved wording. Retained the 384 output token ceiling and existing spending controls. No paid model used during verification. Actual billing and real model intent accuracy remain unmeasured.

### 2026-12-27 · Production Ask release
Both live Ask smoke questions used local planning and calculation. No provider billing measurement was taken.

### 2026-12-27 · Fan session persistence
Codex updated session handling and tests. Session restoration uses local browser storage and signed tokens without model calls.

### 2026-12-27 · Reopening a tab
Codex extended the browser regression test with fixture credentials.

### 2026-12-27 · Live fan session release
The live verification used a local score calculation, with no Sarvam planning call.

### 2026-12-27 · Feed and install controls
Codex implemented the tracker, install UI and tests. No provider calls are introduced.

### 2026-12-27 · Mobile feed layout
Codex inspected Chromium previews and adjusted Score.jsx and styles.css.

### 2026-12-27 · Ask and PWA fixes
Codex implemented and independently reviewed the fixes. Local regression checks used a controlled planner and no paid requests. The Sarvam budget and rate limiter remain in place.

### 2026-12-27 · Submission deployment
Live Ask verification used local planning and one synthetic fan. The API reported the ₹500 cap. No paid prompts were sent by the verification script.

### 2026-12-27 · Persistent replay
Codex implemented replay and browser tests. Replay uses stored deliveries without model calls.

### 2026-12-27 · Replay deployment
The replay smoke check read public delivery frames without asking the model a question.

### 2026-12-27 · Match catch-up
Codex implemented the replay UI and browser checks. The catch-up view uses recorded commentary and score data without model requests.

### 2026-12-27 · Catch-up deployment
The live verification used recorded WebSocket events and the public feed.

### 2026-12-27 · Catch-up visibility
Codex adjusted the catch-up display and browser regression coverage. No model request is needed.
