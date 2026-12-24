# Krikbuzz Live — Codex instructions

Read `KRIKBUZZ_CODEX_CONTEXT.md` in the repository root before planning or changing anything. It contains the full requirements, rubric, architecture, database schema, REST/WS contracts, milestone plan, acceptance tests, deployment and walkthrough notes. It is a pre-implementation spec; proposed defaults are not organizer requirements. Official brief takes precedence; ask about conflicts.

- Use JavaScript ESM, React + Vite, Express, direct SQL via `pg`, PostgreSQL, native `ws`, Redis/BullMQ; no TypeScript, Prisma, Next.js, or silent stack changes.
- Work in bounded milestones. Explain the design and scope, verify each change, update progress and decisions, and record the checkpoint. Continue through the authorized plan after the milestone gate passes. Honor any narrower stop, scope, or review boundary in the current owner request.
- Start with Stage 0 only if repo is empty. Inspect existing files first; never overwrite user work. Keep source straightforward so Vivek can explain it in a 20-minute hackathon walkthrough.
- Preserve exact required endpoint paths and minimum response contracts, score correctness, monotonically increasing per-match ball sequence, transactional outbox, ordered replay, shared rate limits and grounded AI evidence.
- No hardcoded grader results, fake AI, fabricated test output, or numeric claims without evidence. Never commit secrets. Explicit owner approval is required for deployment, repository publication or visibility changes, paid infrastructure, destructive operations, credential creation, rotation, scope changes or disclosure, and force-pushing.
- Update `docs/PROGRESS.md`, `docs/DECISIONS.md`, `docs/TEST_REPORT.md` and `docs/AI_USAGE.md` as work proceeds. Always report failed/not-run tests and unresolved decisions.

## Autonomous development

- The owner authorizes the root and native subagents to plan milestones, create branches and isolated Git worktrees, implement and review features, run tests, fix verified defects, and maintain documentation. Use one root and up to three subagents. Give concurrent writers distinct worktrees and paths. Use the canonical skill map and keep the locked stack and public contracts.
- The root coordinates integration. It may commit, push feature branches, open PRs, and merge into the existing private `viveksarathe/krikbuzz-live` repository using existing authenticated access. Subagents return findings, changes, and test evidence. Do not use this authorization to grant access or change account or repository security settings.
- Merge only after an independent reviewer clears the exact proposed head and all required checks, including GitHub's Foundation checks job `check`, pass for that head on its PR. Recheck the expected head and base before merging. If either changes, revalidate review and CI. Never bypass repository rules. Where protection is unavailable, the root enforces the same gate.
- Check the official brief before changing externally graded behavior. Escalate unresolved requirement conflicts and any action outside the standing authorization. Keep provenance in `docs/EXECUTION_PLAN.md` so a new session can resume without relying on agent memory.
