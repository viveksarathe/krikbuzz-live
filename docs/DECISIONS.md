# Decision log

- Locked: React/Vite, JavaScript ESM, Node/Express, PostgreSQL via pg, native ws, Redis/BullMQ, Sarvam AI, Docker/AWS.
- Stage 0 defaults: Node 24, Express 5, Vite 7, React 19, Tailwind 4; local loopback only, Postgres 17 and Redis 7 images, readiness separate from exact health response. Version selections are implementation defaults, not organizer requirements.
- Stage 0 uses explicit JS ESM code, no ORM and no TypeScript.
- Pending: organizer exact payload schemas, first-over window, partial-over scoring, provider quota, deployment domain and actual infrastructure limits. See master spec.

## Stage 1 database and fixture

- **Owner-approved scope.** Migration and demo seeding are the first slice. Authentication and admin provisioning follow owner review. The future admin command will use explicit credentials and preserve existing admin credentials on repeat.
- **Canonical accounts.** PostgreSQL rejects noncanonical email and independently enforces uniqueness on the stored value. Future signup can rely on a single database constraint for races. Direct inserts must already be normalized.
- **Safe fixture.** Stable UUIDs and a single insert-only transaction preserve an existing match and its cycle pointer. The first cycle and business rules belong to the scoring milestone. A fixture name held by a different ID causes a rollback when inserting a missing row.
- **Initial indexes.** Use key-backed indexes and five access-path indexes for delivery ranges, predictions, chat, and unpublished outbox work. Add player-specific and other foreign-key indexes when queries justify their write cost. Chat's composite foreign key already implies match existence.
- **Integration isolation.** Require `TEST_DATABASE_URL` for `krikbuzz_test` and use fresh per-test schemas. CI is configured with a disposable PostgreSQL 17 service. Local verification used a disposable equivalent. Hosted CI execution is pending.
