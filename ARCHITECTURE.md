# Architecture

See KRIKBUZZ_CODEX_CONTEXT.md for the full proposed target architecture. Stage 0 wiring only:

```mermaid
flowchart LR
  Browser -->|HTTP| Vite
  Vite -->|/api| Express
  Express -->|readiness| PostgreSQL
  Express -->|readiness| Redis
```

Liveness checks whether the HTTP app responds; readiness separately verifies its configured dependencies. Database and Redis listen on loopback in local Compose. A pool reuses database connections, and a transaction helper keeps queries on one client. The migration runner serializes migration processes with a database advisory lock. No domain tables, WebSocket hub, simulator or AI worker are implemented yet.
