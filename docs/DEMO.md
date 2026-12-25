# Krikbuzz Live walkthrough

## Prepare a local session

Follow the [setup](../README.md) with an isolated demo database and Redis. Run the web and API with `npm run dev`, then start `npm run dev:sim` and `npm run dev:outbox` in separate terminals. Use a guest window and a fan account. Use an existing admin only for manual simulation. For a local run with AI disabled, show the refusal paths and the controlled provider tests. Use the live provider and `npm run dev:ai` only after access, quota and spending approval.

## Twenty-minute demonstration

| Time | Action and explanation |
|---|---|
| 0–2 min | Open the match as a guest. Show the score, feed, team names and connection status. The API serves the snapshot, and the socket starts from its last sequence. |
| 2–5 min | Open Scorecard and point to the batter and bowler figures. In `tests/integration/delivery.test.js`, follow four, wide, single. The total is six, the legal count is two, and the cursor is three. Explain how strike and free hits survive restart. |
| 5–9 min | Go offline in one window and keep another live. Return online and compare the feed. The last applied cursor determines which balls replay. Open the [load report](m3-load-fixed.json) and explain the local timing method. |
| 9–12 min | Sign in as a fan and choose a range for the next over. Change it or confirm before the first delivery, including a wide. Compare the guess, actual runs and points in My predictions. Show how the total matches the leaderboard. |
| 12–14 min | Show chat history. With authorized moderation, demonstrate a harmless message and the sixth attempt limit. Otherwise use the injected approval and refusal cases in `tests/integration/chat.test.js`. |
| 14–17 min | Show late commentary and Ask evidence. With authorized access, ask for the innings score and then an unrelated forecast. The model chooses a plan, while the server computes the answer. Without authorization, demonstrate the fixtures in `tests/integration/ask.test.js` and `commentary.test.js`. |
| 17–19 min | Trace `advanceDelivery` and `dispatchBatch`. Explain how a failed acknowledgment leaves a lease, why notification retries can duplicate, and how the hub uses the durable sequence. Show the blocked replay regression. |
| 19–20 min | Explain the single simulator, the limits of a loopback test, and remaining provider, deployment and submission checks. Use the [test report](TEST_REPORT.md) to distinguish measured outcomes from goals. |

## Reproduce the evidence

During an authorized live AI rehearsal, ask “What is the current match score in runs and wickets?” Expand the evidence under the answer. The capped local run returned 5 runs from a four and a wide. See the [browser evidence](TEST_REPORT.md#live-sarvam-browser-rehearsal).

Run `npm test`, `npm run test:integration`, `npm run test:e2e` and `npm run test:load` with the test configuration described in the README. Use an isolated test database and test Redis. The browser tests have both network fixtures and a real local API path. The load test uses one local replica and a shared clock. The stored measurement includes time between creating the event timestamp and committing the transaction.

## Questions to practice

- Why can a wide advance the sequence without advancing the over? Sequence tracks every delivery. Overs count only legal balls.
- Why must the timer and admin use the same transaction? They share the match lock and see the preceding writer's committed lineup and sequence.
- How does the server recover a missed Redis notification? The room checks PostgreSQL periodically and fills from the last sent sequence.
- What keeps an answer grounded? The API pins a cycle and sequence before planning, validates the plan and calculates from committed records only.
- What could break first at 100,000 connected fans? Start by measuring socket memory, outbound bandwidth, event-loop lag and worst-client latency. Each hub shares the database read for a live ball within a room, then sends a frame to each socket. A burst of reconnects adds historical reads and outbound traffic. Spread connections across hubs, keep sequence-based replay and test the reconnect burst. The current local evidence is for 50 clients.

## Optional feature checks

- Show the G1 two-replica loopback report, including 25 clients per replica and ordered recovery on the other replica. Report the live URL measurement separately once it runs.
- Finish an innings, open Scorecard and expand its three highlights. Show the ball evidence and the source label. Use an authorized provider for the live AI selection check.
- Open Scorecard while online, turn off the connection and reload. Point to the saved ball sequence and last-updated time. Restore the connection and check Live.
- With authorized push and an HTTPS origin, sign in, enable wicket alerts and close the tab. Verify a wicket delivers an alert, reopen from it and turn off alerts.
- On the chosen demo browser, press Use microphone, speak the verified score question, review the transcription and submit. Demonstrate the typed fallback if speech recognition is unavailable.
