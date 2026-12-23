# Stage 0 test report

Date: 23 Dec 2026 IST. Environment: local agent Linux, Node v24.24.0, npm 11.21.3.

| Check | Status | Evidence |
|---|---|---|
| npm install | PASS | 328 packages installed; package-lock.json generated |
| npm run lint | PASS | exit 0 |
| npm test | PASS | 3 Vitest files, 11 tests passed (health, config, transaction helper with fake DB client) |
| npm run build | PASS | Vite production build succeeded |
| GET /api/health | PASS | HTTP 200, exact {"status":"ok"} |
| Vite proxy /api/health | PASS | HTTP 200, exact {"status":"ok"} |
| GET / on Vite | PASS | HTTP 200 |
| Readiness without configured dependencies | PASS | HTTP 503, {"status":"not_ready"} |
| Browser rendering | NOT RUN | only build and HTTP smoke checked |
| Docker Compose / real PG / Redis / migrations | NOT RUN | Docker and database services are unavailable in the agent environment |
| GitHub Actions CI | NOT RUN locally | workflow added; check its actual remote run separately |
| Simulator, replay, auth, AI, load test | NOT IMPLEMENTED | later milestones |

Warnings: npm reported an environment proxy-config warning, an ESLint v9 support/deprecation warning, and an esbuild install-script allowlist notice. Build and tests passed under the available install; update the tooling deliberately later instead of bypassing script approval.

## Stage 1 steps 1–2

Environment on 23 Dec 2026 IST was the local macOS workspace on branch `stage-1-schema-and-demo`, Node v26.4.0, Vitest 4.1.12, and disposable Docker PostgreSQL 17.12. Integration commands used `TEST_DATABASE_URL` targeting `krikbuzz_test`; each test used a fresh schema. The CI workflow pins the repository's Node 24 and PostgreSQL 17.

| Check | Observed result |
|---|---|
| `npm run test:integration -- tests/integration/schema.test.js` | Before the migration, seven failed as expected because the schema was absent and the existing runner's rollback test passed. After the migration, all eight passed. |
| `npm run test:integration -- tests/integration/demo-seed.test.js` | Before the seed script, all three failed as expected because the entry point was missing. After adding it, all three passed. |
| `npm run test:integration` | Passed, 11 tests across two files. |
| `npm test` | A sandboxed baseline failed five HTTP tests with `listen EPERM`. With local listener access, all 11 unit and contract tests passed. |
| `npm run test:contract` | Passed, all five health contracts. |
| `npm run lint` and `npm run build` | Both exited 0. |
| `npm run db:migrate` and `npm run db:seed`, twice in the disposable database | Both pairs exited 0. SQL showed two teams, 22 players, zero cycles, and `demo` scheduled at sequence zero. |
| Hosted CI, full Compose and browser smoke, Stage 1 auth and admin provisioning, scoring, and replay | Pending. The database slice used a disposable PostgreSQL container. |

### Review questions

1. Why use `(match_id, id)` for the cycle pointer? The cycle UUID can exist in a different match, so the foreign key verifies both identities.
2. How does PostgreSQL protect email uniqueness? The check accepts only canonical addresses and the unique key arbitrates duplicate inserts.
3. Why can a seed run again after play starts? Stable fixture IDs are inserted with `ON CONFLICT (id) DO NOTHING`, so the seed never updates the match row.
4. Why can two illegal deliveries have the same legal-ball number? `delivery_in_over` counts all deliveries and is the unique position within an over. `legal_ball_no` counts only legal deliveries.
5. What will make sequence contiguous? The scoring transaction will lock the match, allocate `last_seq + 1`, and commit it with the delivery, score, and outbox row.
