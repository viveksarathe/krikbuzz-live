# Krikbuzz Live execution plan

## Resume checkpoint

**Local AI replacement blocked on model qualification.** Worktree `/private/tmp/kl-local-ai`, branch `feat/local-ai`, base `7c385ee4047ebcc49f2959d1112df30e9a3a6339`. Recover the exact head and draft PR with `git rev-parse HEAD` and `gh pr list --state all --head feat/local-ai`. On loopback run `node tests/load/local-ai-smoke.js` with the [pinned model and Compose settings](RELEASE.md#local-inference-rehearsal). The candidate has timed out on commentary and made incorrect Ask and moderation decisions. Resume by checking model quality and sustained commentary coverage with no viewers and under concurrent chat and Ask on an authorized representative host. Private merge requires qualification, independent review and Foundation checks on the exact PR head. EC2/HTTPS rehearsal, real push credentials and public/live grading require their own approvals.

**Voice Ask and release handoff.** Worktree `/private/tmp/kl-voice`, branch `feat/voice-ask`, base `3580e8c60aafdfebdd119b8416642cdc81c882dc`. Recover the exact head, review and CI with `gh pr list --state all --head feat/voice-ask`. After this merge, local release, G1, G2 and all three bonus slices are implemented. Next is the approved release rehearsal on the judging URL. Need the approved EC2/HTTPS target and release window, authorization for continuous Sarvam, and approved VAPID settings for real push. Production BullMQ advisories remain recorded. Verify the 50-client live grade, real G2 selection, tab-closed wicket delivery and a real microphone. Submission instructions and separate publication approval remain pending.

**Wicket alerts.** Worktree `/private/tmp/kl-push`, branch `feat/wicket-alerts`, base `695d1d8ebf8c5b1778fd65ca722a95417a7993bf`. Controlled sender, database and Chromium checks passed. Recover the PR with `gh pr list --state all --head feat/wicket-alerts`. Live push remains gated on an approved HTTPS origin and owner-provided VAPID credentials. Continue to voice Ask after review, CI and merge.

**Offline scorecard.** Worktree `/private/tmp/kl-pwa`, branch `feat/offline-scorecard`, base `94b3bee1c5ea951564b3f933f43f2fe8562c0c99`. The production build and offline Chromium checks pass. Recover the PR with `gh pr list --state all --head feat/offline-scorecard`. Continue to wicket alerts after exact-head review, CI and merge.

**G2 grounded innings highlights.** Worktree `/private/tmp/kl-g2`, branch `feat/innings-highlights`, base `c28a72d1968b63d58d63dfbca1207d51a725e04f`. Local verification uses a controlled provider and isolated PostgreSQL. Resume with `gh pr list --state all --head feat/innings-highlights`. Live Sarvam, deployment and grading approvals remain separate. Next after merge is the offline scorecard.

**G1 two hubs.** Worktree `/private/tmp/kl-g1`, branch `feat/two-hub-release`, base `e6ddb09a11b5393e18bdfd81ff4a878f3d7cd8f9`. Loopback proxy and integration checks passed. Recover the PR with `gh pr list --state all --head feat/two-hub-release`. Required review and CI gate merge. Continue to G2 grounded innings highlights afterward.

**Local release rehearsal.** Worktree `/private/tmp/kl-local-release`, branch `feat/local-release`, base `89ba27da1f9af0921a76798cc157af31b30241fe`. Docker images and loopback HTTP, WS and restart passed. Review the exact head and required CI on the private PR before merge. Continue to G1 two-instance verification next. Resolve the provider dependency disposition and obtain owner approval before live operation.

**Lean review workflow.** Root owns development and automated testing. One reviewer inspects a coherent exact head. Worktree `/private/tmp/kl-lean`, branch `chore/lean-review`, base `436cc3a`. See [PR #18](https://github.com/viveksarathe/krikbuzz-live/pull/18) for the exact head, review and CI. Continue to the local release rehearsal after both checks pass and the PR merges.

**Organizer cadence.** Worktree `/private/tmp/kl-demo-cadence`, branch `fix/demo-cadence`, base `3ef55e90d9cf319bc59dabf10d14d2535a605ecc`. The live scheduler leaves 250 ms of headroom under the organizer's three-second interval. The local 50-client and replay measurements are in [TEST_REPORT.md](TEST_REPORT.md#organizer-cadence-validation). Resume the exact-head review and CI gate with `gh pr list --state all --head fix/demo-cadence`. Next work is the local release rehearsal below. The live grader run, deployment and submission remain pending.

**Sarvam browser rehearsal.** Five additional authorized requests verified chat acceptance and rejection, one grounded score answer and two live commentary lines. One valid score question received a refusal. See [TEST_REPORT.md](TEST_REPORT.md) for exact wording and evidence. The demo stays in disabled mode. A continuous AI allowance and release approvals are pending. Documentation worktree `/private/tmp/kl-sarvam-browser`, branch `docs/sarvam-browser-rehearsal`, base `e9de052a6ebc10446af70fa7bd4f5c8d78f225e5`. Recover its PR with `gh pr list --state all --head docs/sarvam-browser-rehearsal`.

**Prediction feedback.** [PR #14](https://github.com/viveksarathe/krikbuzz-live/pull/14) from `/private/tmp/kl-predict`, branch `fix/prediction-feedback`, base `de15c8b4734f1e347d24e362e1d131ef4d36d9e5`. The branch tip contains confirmation, personal results, boundary timing and the review fixes for keyboard focus and cycle rollover. Check `gh pr view 14` and `gh pr checks 14` for the exact head, review and Foundation checks before merging. After merge, fast-forward the clean demo checkout and restart only the simulator. Live AI and release approvals remain pending.

**M2.3 merged.** [PR #6](https://github.com/viveksarathe/krikbuzz-live/pull/6) merged the independently approved head `6bdd9542e49504725728ad4c656d951ebd9056fd` into main at `36a0c8d51c30bd2ce94ca2ef21fd7ee32c816f08`. [Foundation checks](https://github.com/viveksarathe/krikbuzz-live/actions/runs/51525469349) passed. The fetched merge tree matches the proposed head. Private GitHub access is restored. Keep all earlier worktrees and untracked skills intact.

**M2.4 merged.** [PR #7](https://github.com/viveksarathe/krikbuzz-live/pull/7) landed at `ac3b20f6266f81ffd68f03afdd68a26df6e6d5da` after independent review of `6a2d2209af5f4d082f0067b53f02603801acd85b` and [PR CI](https://github.com/viveksarathe/krikbuzz-live/actions/runs/51528146151). The merged tree matched the reviewed commit.

**M3 merged.** [PR #8](https://github.com/viveksarathe/krikbuzz-live/pull/8) landed at `0050b75988affb16a2c3325ace38db99dfc97dd1`. Independent review approved `3b1470ee0574783f7f7a5760b0a1fa92fa12fafa`. [PR CI](https://github.com/viveksarathe/krikbuzz-live/actions/runs/51558409093) passed and the merge tree matched. The [load report](m3-load-fixed.json) records loopback results.

**M4 merged.** [PR #9](https://github.com/viveksarathe/krikbuzz-live/pull/9) landed at `76c6844e67272c4a471bdc1a416b61fcbe6075e8` after independent review of `5b6b484e3c91d90a3c62161b4a3406e55d502ca3` and [PR CI](https://github.com/viveksarathe/krikbuzz-live/actions/runs/51559509894). The merge tree matched.

**M5 merged.** [PR #10](https://github.com/viveksarathe/krikbuzz-live/pull/10) landed at `92b9771a4686c560278b65f87389b092990d0896` after independent review of `a9925aa76d90108a6e47a83d4a8d7d802aa8fa39` and [PR CI](https://github.com/viveksarathe/krikbuzz-live/actions/runs/51560841193). The tree matched. Live moderation remains unverified.

**M6 merged.** [PR #11](https://github.com/viveksarathe/krikbuzz-live/pull/11) landed at `d67a445e07692bf787c5e8f04b5cb822a25c15b5` after review of `d29786bc75ca80eddbae2243a61216737f5cf99a` and [PR CI](https://github.com/viveksarathe/krikbuzz-live/actions/runs/51639246404). Merge tree verified. Live provider checks still require authorization.

**M7 merged.** [PR #12](https://github.com/viveksarathe/krikbuzz-live/pull/12) landed at `a908cea8d4bdf4e9bfef36e979771c4a77e5eeb6`. Independent review approved `4f6107c26bd53cb234757f8e26a7bca0234b3a67`. [PR CI](https://github.com/viveksarathe/krikbuzz-live/actions/runs/51662175555) passed. The merged tree matched. See [DEMO.md](DEMO.md).

**Workflow update.** The policy branch is based on the M7 merge above. Use `/private/tmp/kl-policy` on `chore/agent-workflow` or a fresh worktree from private main. Check `git status -sb`, `git rev-parse HEAD`, `git fetch origin main` and `gh pr list --state all --head chore/agent-workflow`. Check the actual head and base before resuming an open PR. Reuse the existing PR. Revalidate review and CI after changes. For the exact head, use the PR review record and the Foundation checks run on its pull_request event. Preserve all prior worktrees.

**Live Sarvam smoke passed.** Five bounded requests on `d8f8ec123593918e5da4460a80b88f446d838132` verified moderation, grounded Ask and one two-ball commentary batch. See [TEST_REPORT.md](TEST_REPORT.md). The demo still uses `AI_MODE=disabled`. Enabling ongoing AI requires a separate approved quota and spend limit. Deployment and public submission still require separate approval. The documentation branch is `docs/sarvam-smoke` in `/private/tmp/kl-sarvam-smoke`. Use `gh pr list --state all --head docs/sarvam-smoke` to recover its PR.

Node 24 is pinned by `.nvmrc` and the CI workflow. Use a Node version manager or `npx --yes --package=node@24 -c 'node --version && npm ci'` and use the same wrapper for npm commands. The database harness requires an explicit `TEST_DATABASE_URL` targeting a disposable database named `krikbuzz_test` and creates and drops a random schema per test. Give independent writers separate Git worktrees and give jobs separate containers/loopback ports where contention warrants it. Never run integration fixtures against the shared application database.

## Ownership and gates

- The root plans, implements, runs automated QA, fixes, documents and integrates. Its sole subagent independently reviews the exact diff, affected callers, dependencies and tests.
- Use relevant [skills](SKILL_MAP.md). For behavior changes, observe a failing test first. Run focused and full checks, obtain independent review, fix and re-review changes, then push and open a private PR. Record the reviewed SHA, required checks, and merge SHA. The root enforces Foundation checks / `check` on the PR plus every repository-required check. Verify the base and head are current before merging. A new head needs fresh evidence.
- During setup GitHub reported main unprotected. The rules and required-check protection endpoints returned HTTP 403 for this private repository on its current plan. Foundation CI exists and the root can enforce it before merging. Repository-enforced protection, a least-privilege GitHub identity, and private-repo secret scanning require owner action. Retain private visibility.
- Stop for a failed gate that cannot be resolved, unclear official requirements, credentials, deployment, paid infrastructure, publication, destructive operations, or another owner-scoped stop point. Preserve dirty worktrees and never reset or force-push. Record a recovery path with the exact branch, commit, and failing command.

## Remaining milestones

The organizer's supplied brief confirms the existing REST and WebSocket paths, the always-live match ID `demo`, a delivery at least every three seconds, and a live-link test of 50 clients receiving every ball within one second with reconnect replay. No deadline, publishing instructions or judging availability dates were supplied in that brief.

| Priority | Depends on | Slice and acceptance |
|---|---|---|
| 1 | Latest private main | **Local release rehearsal.** Package the API, web, simulator, outbox and AI worker for Docker/EC2. Rehearse the production proxy, health, upgrade and restart paths locally. Verify the existing npm advisories and record the production dependency disposition. |
| 2 | Local release, local inference qualification and owner approvals | **Live grading run.** Verify the live URL, the required endpoints and the 50-client fan-out and replay. Verify continuous grounded commentary, Ask and moderation on the approved target. |
| 3 | Live grading run and submission instructions | **Walkthrough and handoff.** Rehearse replay, evidence and the first bottlenecks at 100,000 connected fans. Verify judge access and the submission only after explicit authorization. |
| 4 | Local release baseline | **Optional sequence.** G1, G2, offline scorecard, wicket alerts, then voice Ask. Keep the mandatory live grading and release gates. |


## Earlier setup evidence

- Baseline base `eba6dce`. [PR #4 CI](https://github.com/viveksarathe/krikbuzz-live/actions/runs/51332034784) and [main CI](https://github.com/viveksarathe/krikbuzz-live/actions/runs/51333097460) passed.
- Local baseline on Node 24.24.0 with a clean npm install passed 93 unit/contract and 26 PostgreSQL integration cases, lint, and build. The dependency audit returned zero reported vulnerabilities at the time of the run. Details are in [TEST_REPORT.md](TEST_REPORT.md).
- Native read-only pilot observed root plus three concurrently running agents. Architecture acknowledged a live message and traced row locking, cycle anchors, and the free-hit restore contract. Independent review found no actionable defect in supported M2.1/M2.2 paths. It flagged the documented boundary metadata handoff and, on a resumed follow-up turn, identified Foundation checks / `check` and the concurrency test's outcome-only evidence. QA confirmed the per-test schema harness and identified delivery rollback, serialization, restart and transition gaps. The root checked these claims against the scorer, service, migration, CI, guide and tests. All three agents completed and had no active turns.
- Browser integration host was unavailable during the audit. Node 24 meets Playwright's requirements and npm metadata for `@playwright/test` was reachable. M7 subsequently added Chromium and browser coverage. [Playwright installation guide](https://playwright.dev/docs/intro)
