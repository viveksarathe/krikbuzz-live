# Krikbuzz Live

India AI Open solo full-stack build. The local foundation, PostgreSQL schema, scheduled demo fixture, and authentication API are available. Cricket simulation is pending.

## Setup locally

Requirements: Node.js 24 (see .nvmrc), npm, Docker Desktop or Docker Engine + Compose v2.

```bash
npm ci
cp .env.example .env
npm run dev:infra
docker compose ps
npm run db:migrate
npm run db:seed
export JWT_SECRET="$(node -p "require('node:crypto').randomBytes(32).toString('base64url')")"
npm run dev
```

Open http://localhost:5173. Express serves http://127.0.0.1:3000/api/health, and Vite proxies /api to Express. /api/ready returns 200 only when configured Postgres and Redis both respond.
If Docker is unavailable, run `npm run dev` to verify UI/API health. Readiness is expected to be 503 without configured dependencies. Existing local `.env` files may need their loopback URLs aligned with the Compose host ports, PostgreSQL `5433` and Redis `6380`.

The exported JWT secret lasts for the shell session. Use a stable, private `JWT_SECRET` across restarts and API instances when tokens must remain valid. The API requires `DATABASE_URL` and `JWT_SECRET` at startup. `JWT_TTL` defaults to `1h`.

## Authentication API

- `POST /api/auth/signup` accepts `{email,password,name}` and returns `201` with `{token,user}`. Email is trimmed and lowercased. The name is trimmed and must contain 1–80 characters. Passwords must be 8–72 UTF-8 bytes. Signup always creates a fan and returns `409` if the canonical email is already registered.
- `POST /api/auth/login` accepts `{email,password}` and returns `200` with `{token,user}`. An unknown account or incorrect password returns the same `401` response.
- Authenticated requests use `Authorization: Bearer <token>`. User responses include `id`, `email`, `name`, and `role`. Stage 1 has public health and auth routes. The reusable guards are ready for protected match routes in later stages.

For admin setup, use `npm run db:seed:admin` with `ADMIN_EMAIL` and `ADMIN_PASSWORD` in the command environment or private `.env` file. See [admin provisioning](database/seeds/README.md) for rerun behavior.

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

Stage 1 is ready for owner review before work starts on the scoring engine.
