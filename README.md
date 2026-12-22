# Krikbuzz Live

India AI Open solo full-stack build. **Stage 0 only:** local foundation, not a working cricket simulator yet.

## Setup locally

Requirements: Node.js 24 (see .nvmrc), npm, Docker Desktop or Docker Engine + Compose v2.

```bash
npm ci
cp .env.example .env
npm run dev:infra
docker compose ps
npm run db:migrate
npm run dev
```

Open http://localhost:5173. Express serves http://127.0.0.1:3000/api/health, and Vite proxies /api to Express. /api/ready returns 200 only when configured Postgres and Redis both respond.
If Docker is unavailable, run npm run dev to verify the UI/API health only; readiness is expected to be 503. No domain schema is implemented yet.

```bash
npm run lint
npm test
npm run build
```

Stop local containers with `docker compose stop` (preserves data). Do not use `down -v` unless explicitly deleting local data.

## Documentation

- [Codex development specification](KRIKBUZZ_CODEX_CONTEXT.md)
- [Persistent development instructions](AGENTS.md)
- [Architecture](ARCHITECTURE.md)
- [Progress](docs/PROGRESS.md), [Decisions](docs/DECISIONS.md), [Test report](docs/TEST_REPORT.md), [AI usage](docs/AI_USAGE.md)

No production deployment, no credentials, no real matches or AI calls yet. Next: Stage 1 domain schema and authentication, after owner review.
