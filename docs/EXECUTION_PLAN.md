# Krikbuzz Live execution plan

## Resume checkpoint

**M2.3 merged.** [PR #6](https://github.com/viveksarathe/krikbuzz-live/pull/6) merged the independently approved head `6bdd9542e49504725728ad4c656d951ebd9056fd` into main at `36a0c8d51c30bd2ce94ca2ef21fd7ee32c816f08`. [Foundation checks](https://github.com/viveksarathe/krikbuzz-live/actions/runs/51525469349) passed. The fetched merge tree matches the proposed head. Private GitHub access is restored. Keep all earlier worktrees and untracked skills intact.

**M2.4 merged.** [PR #7](https://github.com/viveksarathe/krikbuzz-live/pull/7) landed at `ac3b20f6266f81ffd68f03afdd68a26df6e6d5da` after independent review of `6a2d2209af5f4d082f0067b53f02603801acd85b` and [PR CI](https://github.com/viveksarathe/krikbuzz-live/actions/runs/51528146151). The merged tree matched the reviewed commit.

**M3 merged.** [PR #8](https://github.com/viveksarathe/krikbuzz-live/pull/8) landed at `0050b75988affb16a2c3325ace38db99dfc97dd1`. Independent review approved `3b1470ee0574783f7f7a5760b0a1fa92fa12fafa`. [PR CI](https://github.com/viveksarathe/krikbuzz-live/actions/runs/51558409093) passed and the merge tree matched. The [load report](m3-load-fixed.json) records loopback results.

**M4 merged.** [PR #9](https://github.com/viveksarathe/krikbuzz-live/pull/9) landed at `76c6844e67272c4a471bdc1a416b61fcbe6075e8` after independent review of `5b6b484e3c91d90a3c62161b4a3406e55d502ca3` and [PR CI](https://github.com/viveksarathe/krikbuzz-live/actions/runs/51559509894). The merge tree matched.

**M5 chat** starts from that merge on m5-moderated-chat in /private/tmp/kl-m5. Preserve earlier worktrees. QA works in /private/tmp/kl-qa5. PR #10 is open. The first PR run failed on simulator restart timing. A test fix waits for observable advisory lock release. Verify genuine Redis and PostgreSQL with local moderation fixtures. Confirm review and exact-head CI before merging. Live provider use requires separate authorization. Next is M6 commentary and grounded Q&A.

Effective session: workspace-write with restricted network and managed approval. The setup profiles are checked in. Native delegation uses inherited model settings and explicit role instructions. This session did not expose a runtime model/effort readback or custom-role selector. QA writes tests separately, implementation owns the match module, and review is read-only by instruction.

Node 24 is pinned by `.nvmrc` and the CI workflow. Use a Node version manager or `npx --yes --package=node@24 -c 'node --version && npm ci'` and use the same wrapper for npm commands. The database harness requires an explicit `TEST_DATABASE_URL` targeting a disposable database named `krikbuzz_test` and creates and drops a random schema per test. Give independent writers separate Git worktrees and give jobs separate containers/loopback ports where contention warrants it. Never run integration fixtures against the shared application database.

## Ownership and gates

- Root plans dependency order, delegates independent work, verifies evidence, and handles GitHub integration. Implementation owns production changes in its assigned worktree. QA owns assigned acceptance tests and fault scenarios. The reviewer independently checks the exact proposed head and reports actionable findings.
- Use [SKILL_MAP.md](SKILL_MAP.md). Plan first, observe a failing test, implement, rerun focused and full checks, send the exact head for independent review, fix and re-review changes, then push and open a private PR. Record the reviewed SHA, required checks, and merge SHA. The root enforces Foundation checks / `check` on the PR plus every repository-required check. Verify the base and head are current before merging. A new head needs fresh evidence.
- GitHub currently reports main unprotected. The rules and required-check protection endpoints return HTTP 403 for this private repository on its current plan. Foundation CI exists and the root can enforce it before merging. Repository-enforced protection, a least-privilege GitHub identity, and private-repo secret scanning require owner action. Retain private visibility.
- Stop for a failed gate that cannot be resolved, unclear official requirements, credentials, deployment, paid infrastructure, publication, destructive operations, or another owner-scoped stop point. Preserve dirty worktrees and never reset or force-push. Record a recovery path with the exact branch, commit, and failing command.

## Remaining milestones

| Priority | Depends on | Slice and acceptance |
|---|---|---|
| P0 | Authentication, match state, Redis | **M5 chat.** Shared limit of five attempts per ten seconds, moderation with 422 for rejected content, and persistence/broadcast only for approved messages. Verify races and multi-instance limits. |
| P0 | Durable deliveries and provider authorization | **M6 AI.** Async commentary in batches of two with bounded retries. Verify grounded answers with evidence from committed match data. Use explicit local test doubles and distinguish provider-backed evidence. |
| P0 | Stable APIs and replay | **M7 mobile frontend and verification.** Cover guest and fan journeys, live updates, reconnect, predictions, chat and match Q&A. Introduce JS Playwright smoke coverage with Chromium in CI when browser work starts. Record a walkthrough with actual test and reliability evidence. |
| Later | Core passes, owner approval where applicable | **G1/G2 and release.** Two-replica behavior, exactly three grounded highlights, deployment and public submission only after explicit authorization. Preserve Docker/EC2 and the locked stack. |

For M2.3, persist top-level `balls.event_payload.freeHitPending` after every ball, read the latest committed payload for the same innings across all overs, and save the explicit boundary marker for replay. `match_cycles.first_seq` is the cycle anchor. Only a committed delivery advances `matches.last_seq`. Exercise a controlled lock overlap because existing initialization tests verify the outcome of concurrency without observing a blocked connection. Four specialist bowlers per seeded side can cover only 16 overs at four each. Include a qualified all-rounder in a full-innings rotation test.

## Verified evidence

- Baseline base `eba6dce`. [PR #4 CI](https://github.com/viveksarathe/krikbuzz-live/actions/runs/51332034784) and [main CI](https://github.com/viveksarathe/krikbuzz-live/actions/runs/51333097460) passed.
- Local baseline on Node 24.24.0 with a clean npm install passed 93 unit/contract and 26 PostgreSQL integration cases, lint, and build. The dependency audit returned zero reported vulnerabilities at the time of the run. Details are in [TEST_REPORT.md](TEST_REPORT.md).
- Native read-only pilot observed root plus three concurrently running agents. Architecture acknowledged a live message and traced row locking, cycle anchors, and the free-hit restore contract. Independent review found no actionable defect in supported M2.1/M2.2 paths. It flagged the documented boundary metadata handoff and, on a resumed follow-up turn, identified Foundation checks / `check` and the concurrency test's outcome-only evidence. QA confirmed the per-test schema harness and identified delivery rollback, serialization, restart and transition gaps. The root checked these claims against the scorer, service, migration, CI, guide and tests. All three agents completed and had no active turns.
- Browser integration host was unavailable during the audit. Node 24 meets Playwright's requirements and npm metadata for `@playwright/test` was reachable. Browser package and binary installation and E2E execution remain pending. [Playwright installation guide](https://playwright.dev/docs/intro)
