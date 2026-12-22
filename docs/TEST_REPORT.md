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
