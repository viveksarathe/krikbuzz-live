# Development progress

Stage 0 — foundation: workspaces, UI/API health flow, local Compose configuration, database pool, migration runner, tests, CI and docs. No feature implementation.
Stage 1 steps 1–2 — approved after external architecture and source-code review. The initial PostgreSQL schema and repeat-safe synthetic demo seed are committed at `33b87fe`. Integration tests use a separate PostgreSQL database and per-test schemas.

Stage 1 steps 3–4 — implemented on `stage-1-schema-and-demo` and awaiting owner review. Signup, login, Bearer authentication, current-role authorization, and explicit admin provisioning are in place. Guard integration with real match routes starts with Stage 2 after owner approval.

Stage 0 and Stage 1 checks are recorded in the [test report](TEST_REPORT.md). The Stage 1 database tests ran against disposable Docker PostgreSQL. The GitHub repository remains private pending publication approval.
