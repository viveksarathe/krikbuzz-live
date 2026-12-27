# Development progress

Stage 0 — foundation: workspaces, UI/API health flow, local Compose configuration, database pool, migration runner, tests, CI and docs. No feature implementation.
Stage 1 steps 1–2 — approved after external architecture and source-code review. The initial PostgreSQL schema and repeat-safe synthetic demo seed are committed at `33b87fe`. Integration tests use a separate PostgreSQL database and per-test schemas.

Stage 1 steps 3–4 — merged into `main` in PR #1 after the GitHub checks passed. Signup, login, Bearer authentication, current-role authorization, and explicit admin provisioning are in place.

Stage 2 M2.1 — match initialization merged into `main` from `4ee05c8` through [PR #2](https://github.com/viveksarathe/krikbuzz-live/pull/2), merge commit `19bd97bc081c97cfeb41de07a7cbbf1fcc83acea`. The Foundation checks passed for both the branch push and the PR. Both completed feature branches were deleted locally and on GitHub after verifying their commits were in `main`.

Stage 2 M2.2 — merged through [PR #4](https://github.com/viveksarathe/krikbuzz-live/pull/4) at `eba6dce`. The follow-up accepts a pending free hit restored into an empty over and specifies the persisted flag in the codebase guide. Foundation checks passed for the PR and merged main.

Autonomous setup — isolated development checkout, current policy, role configuration, and read-only pilot documented in [EXECUTION_PLAN.md](EXECUTION_PLAN.md). The owner authorized autonomous continuation after PR #5. M2.3 landed in PR #6.

Stage 0 and Stage 1 checks are recorded in the [test report](TEST_REPORT.md). The Stage 1 database tests ran against disposable Docker PostgreSQL. The GitHub repository remains private pending publication approval.

## M2.3 — transactional delivery

The local delivery service now commits the score, player figures, replay and pending ball event atomically. See the [guide](CODEBASE_GUIDE.md) and [test evidence](TEST_REPORT.md). Integration status and the next dependency are in the [checkpoint](EXECUTION_PLAN.md).

## M2.3 merged

PR #6 landed at `36a0c8d51c30bd2ce94ca2ef21fd7ee32c816f08`. The reviewed head `6bdd9542e49504725728ad4c656d951ebd9056fd` matches the merged tree. M2.4 exposes the stored score and shares the existing delivery service between the admin route and a standalone clock.

## M2.4 — simulator and match API

Guests can discover the fixture, read its current score and recover every committed delivery. The simulation process and admin action both call the M2.3 service. Local results are in TEST_REPORT.md and the integration gate is in EXECUTION_PLAN.md.

PR #7 merged at `ac3b20f6266f81ffd68f03afdd68a26df6e6d5da`. The single simulator and REST API now feed the M3 dispatcher and WebSocket hub. See the execution checkpoint for integration status.

## M3 and M4

PR #8 merged the dispatcher and ordered replay into main. M4 adds fan predictions, private prediction history and a public leaderboard. The implementation and tests are on m4-predictions. Use EXECUTION_PLAN.md for integration status.

## M4 merged and M5 chat

PR #9 landed prediction windows and live rankings. M5 introduces a shared Redis sliding window, a configurable Sarvam moderator and a guest-readable chat history. Live provider validation awaits authorization. See the execution checkpoint for current integration status.

## M5 merged and M6 AI

PR #10 merged moderated chat. M6 adds an asynchronous commentary worker and a fan question endpoint with evidence from pinned deliveries. Provider-backed acceptance is pending authorization. The codebase guide covers local behavior and the execution plan tracks integration.

## M6 merged and M7 match centre

PR #11 merged the worker and grounded Ask endpoint. M7 replaces the setup screen with a responsive match centre and browser checks. See DEMO.md for a timed walkthrough. Provider verification and release actions remain owner-gated.

## Autonomous workflow update

M7 merged in PR #12. The current workflow and owner-gated release steps are tracked in [EXECUTION_PLAN.md](EXECUTION_PLAN.md).

## Prediction feedback

Fans can review the range before submitting and compare each guess with the actual runs and points in the current cycle. The simulator gives a three-second interval at over boundaries on the default cadence.

## Live Sarvam smoke

Five authorized requests verified moderation, Ask and a two-ball commentary batch in an isolated test schema. The demo still has AI disabled. [Test evidence](TEST_REPORT.md)

The capped browser rehearsal confirmed moderation, evidence display and live commentary. One valid score question was refused. Use the verified wording in the walkthrough. [Browser evidence](TEST_REPORT.md#live-sarvam-browser-rehearsal)

## Organizer cadence

The organizer confirmed the three-second delivery requirement. The simulator now targets 2.75 seconds at over boundaries. A real local simulator run reached 50 WebSocket clients and recovered a reconnect in sequence. The grader's live-link run remains pending.

The release Compose stack built and passed an isolated Nginx smoke test, including WebSocket replay after simulator restart. G1 adds the second API replica and failover tests.

The G1 local rehearsal distributed 50 clients across two containers. All 25 connections affected by replica loss recovered and resumed live through the surviving hub.

G2 adds three innings highlights with verified evidence, bounded retries and a labeled fallback. Real provider selection for G2 remains unverified.

The production app can reopen one saved public scorecard offline. It shows the saved sequence and last-updated time. Wicket alerts will use the same service worker.

Wicket alerts are implemented and verified with a controlled sender. Live delivery with the tab closed still needs an approved secure origin and VAPID configuration.

Voice Ask adds optional browser transcription to the same editable Ask field. The transcript is sent only when a fan submits the question. The real microphone walkthrough remains pending.

Viewer-only commentary is ready for local owner review from `feat/viewer-only-commentary`, based on `7c385ee`. The release switch is `COMMENTARY_MODE=viewer-only`. No AWS, provider, or public tests ran.

Capped live Sarvam smoke passed locally for idle, watched and disconnected phases. AWS and sustained watcher usage remain unverified.

The local viewer-only release now defaults to a shared ₹500 Sarvam application budget. Migration and budget integration tests passed, and the change was independently reviewed. The GitHub and AWS release gates remain pending.


### Commentary prose revision

Local commentary revision stores simulated delivery details and asks Sarvam for a sentence from those facts. Deployment pending.

Release checklist: deploy the exact CI-verified commit using the existing Compose project and release environment. Confirm viewer-only commentary and the ₹500 ledger limit for both API and worker. This revision adds no database migration. Retain the d2820ea release directory and its images for rollback. After promotion, check HTTPS health and readiness, confirm a fresh signed-out session receives a score before commentary, and compare the ledger after disconnecting all test viewers.


### Commentary lookahead

Implemented optional 12-delivery Sarvam lookahead for the release Compose simulator. Enable with COMMENTARY_LOOKAHEAD=1 after owner review. No release or database migration has been applied.


### Ask, session and branding

Locally added direct Ask calculations for common questions, same-tab session persistence, IPL demo team labels and a new site mark/favicon. Apply the demo seed in the next approved rollout to update existing team labels without resetting match history.

The local demo now shows Chennai Super Kings vs Royal Challengers Bengaluru with team score cards and crests from the official IPL teams page (https://www.iplt20.com/teams). Squads are still simulated and use the same stable IDs.

Ask ranking follow-up: best or worst without a metric now requests clarification. Fewest runs uses committed deliveries and includes only batters who faced at least one ball. All eight Ask integration tests passed. Pending deployment.

Added local support for recent-over totals and a structured answer card. The earlier ambiguous player-ranking fix is included. Deployment remains pending.

### 2026-12-27 · Ask calculations and presentation
Local release worktree on e8888a1. Replaced the separate recent-over tool with a reusable lastOvers filter. Added whole-match totals, player and over queries, chase figures, and explicit checks for conflicting model plans. The answer panel shows breakdowns and hides stale answers while editing. Pending owner review and deployment.

### 2026-12-27 · Production Ask release
Deployed de9f33f API and web to EC2. The workers remain on e8888a1. Source is local pending publication approval.

### 2026-12-27 · Fan session persistence
Implemented fan session restoration across tabs and browser restarts locally. Pending owner review and rollout.

### 2026-12-27 · Reopening a tab
Verified closing the original tab and reopening the site locally. Production still runs de9f33f.

### 2026-12-27 · Live fan session release
Deployed d84cba2 API and web to EC2. The commit is local on feat/submission-polish.

### 2026-12-27 · Feed and install controls
Added live ball tracker, seven feed filters and an install control. Preview at http://127.0.0.1:5192 uses fixture commentary and disables the service worker. Pending review and deployment.

### 2026-12-27 · Mobile feed layout
Updated the mobile match header, navigation, tracker spacing and feed layout locally.

### 2026-12-27 · Ask and PWA fixes
Final submission fixes for Ask and PWA on feat/submission-polish. PR #29 tracks the release.

### 2026-12-27 · Submission deployment
Deployed fb4f630 API and web. PR #29 passed both checks. Automatic approval review blocked the merge pending explicit authorization.

### 2026-12-27 · Persistent replay
Added persistent per-match WebSocket replay across reloads and browser reopening. The release includes the previous Ask and PWA deployment notes.

### 2026-12-27 · Replay deployment
Deployed web 5b3d09f to EC2. PR #29 contains the replay fix.

### 2026-12-27 · Match catch-up
Added Match catch-up for the most recent replay in the scoreboard. The dialog keeps the missed range available after refresh.

### 2026-12-27 · Catch-up deployment
Deployed web 5000019 with Match catch-up. PR #29 contains the release.

### 2026-12-27 · Catch-up visibility
Made Match catch-up visible on first visits and after reconnects.
