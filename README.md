# Krikbuzz Live

India AI Open solo full-stack build. The local foundation, domain schema, and scheduled demo fixture are available. Authentication and cricket simulation are pending.

## Setup locally

Requirements: Node.js 24 (see .nvmrc), npm, Docker Desktop or Docker Engine + Compose v2.

```bash
npm ci
cp .env.example .env
npm run dev:infra
docker compose ps
npm run db:migrate
npm run db:seed
npm run dev
```

Open http://localhost:5173. Express serves http://127.0.0.1:3000/api/health, and Vite proxies /api to Express. /api/ready returns 200 only when configured Postgres and Redis both respond.
If Docker is unavailable, run `npm run dev` to verify UI/API health. Readiness is expected to be 503 without configured dependencies. Existing local `.env` files may need their loopback URLs aligned with the Compose host ports, PostgreSQL `5433` and Redis `6380`.

```bash
npm run lint
npm test
npm run build
```

Integration tests require a separate PostgreSQL database named `krikbuzz_test`. With the default local Compose user and password, create it once and run the tests with this explicit URL.

```bash
docker compose exec postgres createdb -U krikbuzz krikbuzz_test
TEST_DATABASE_URL=postgresql://krikbuzz:localdev@127.0.0.1:5433/krikbuzz_test npm run test:integration
```

Use your local credentials if you changed the example defaults. Each test creates and cleans up its own schema inside the test database.

Stop local containers with `docker compose stop` (preserves data). Do not use `down -v` unless explicitly deleting local data.

## Documentation

- [Codex development specification](KRIKBUZZ_CODEX_CONTEXT.md)
- [Persistent development instructions](AGENTS.md)
- [Architecture](ARCHITECTURE.md)
- [Progress](docs/PROGRESS.md), [Decisions](docs/DECISIONS.md), [Test report](docs/TEST_REPORT.md), [AI usage](docs/AI_USAGE.md)

The next Stage 1 slice is signup, login, authorization, and explicit admin provisioning after owner review.
