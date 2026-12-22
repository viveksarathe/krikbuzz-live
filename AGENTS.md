# Krikbuzz Live — Codex instructions

Read `KRIKBUZZ_CODEX_CONTEXT.md` in the repository root before planning or changing anything. It contains the full requirements, rubric, architecture, database schema, REST/WS contracts, milestone plan, acceptance tests, deployment and walkthrough notes. It is a pre-implementation spec; proposed defaults are not organizer requirements. Official brief takes precedence; ask about conflicts.

- Use JavaScript ESM, React + Vite, Express, direct SQL via `pg`, PostgreSQL, native `ws`, Redis/BullMQ; no TypeScript, Prisma, Next.js, or silent stack changes.
- Work incrementally: explain the problem and proposed design in simple language, list files, implement one milestone, run relevant tests, report exact outcomes and trade-offs, update progress and decisions, then stop for owner review before proceeding.
- Start with Stage 0 only if repo is empty. Inspect existing files first; never overwrite user work. Keep source straightforward so Vivek can explain it in a 20-minute hackathon walkthrough.
- Preserve exact required endpoint paths and minimum response contracts, score correctness, monotonically increasing per-match ball sequence, transactional outbox, ordered replay, shared rate limits and grounded AI evidence.
- No hardcoded grader results, fake AI, fabricated test output, or numeric claims without evidence. Never commit secrets. No paid infrastructure, deployment, remote publication, destructive DB action or force-push without explicit owner approval.
- Update `docs/PROGRESS.md`, `docs/DECISIONS.md`, `docs/TEST_REPORT.md` and `docs/AI_USAGE.md` as work proceeds. Always report failed/not-run tests and unresolved decisions.
