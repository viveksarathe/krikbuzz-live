# Architecture

See `KRIKBUZZ_CODEX_CONTEXT.md` for the full proposed target architecture. The local HTTP wiring is below.

```mermaid
flowchart LR
  Browser -->|HTTP| Vite
  Vite -->|/api| Express
  Express -->|readiness| PostgreSQL
  Express -->|readiness| Redis
```

Liveness checks whether the HTTP app responds. Readiness separately verifies its configured dependencies. Database and Redis listen on loopback in local Compose. A pool reuses database connections, and a transaction helper keeps queries on one client.

## Initial PostgreSQL schema

| Table | Purpose and integrity rules |
|---|---|
| `schema_migrations` | Records one checksum and apply time per migration filename. The runner uses a session advisory lock and commits each file with its ledger record. |
| `users` | UUID account key, canonical lowercase email with surrounding whitespace rejected, unique email, and a checked role that defaults to `fan`. Stores the password hash field for the auth slice. |
| `teams` | UUID identity with unique name and abbreviation. |
| `players` | UUID identity and a required team. A name is unique within its team. |
| `matches` | Permanent text ID such as `demo`, two distinct teams, and a nonnegative `last_seq` starting at zero. The nullable current-cycle pointer includes the match ID so a match can only point at its own cycle. |
| `match_cycles` | Each run of a match has a UUID and a cycle number unique within the match. The additional unique `(match_id, id)` key supports foreign keys that enforce cycle ownership. Checks restrict status, innings number, sequence bounds, and any known target. |
| `innings` | One row per `(cycle_id, number)`. Batting and bowling teams must differ. Active players are optional references. Checks constrain runs, extras, wickets, legal deliveries, and sequence bounds. |
| `overs` | One row per `(cycle_id, innings, over_no)` with a composite innings foreign key. Tracks runs, legal-ball count, and opening and locking timestamps. Checks restrict over number, status, and any recorded bucket. |
| `player_stats` | One row per player per innings, linked to the player and composite innings key. Batting and bowling counters start at zero and stay nonnegative. |
| `balls` | `(match_id, seq)` is the durable delivery key. The match/cycle and cycle/innings/over foreign keys agree on scope. Another unique key protects delivery position within an over, including wides and no-balls. Checks cover sequence, delivery position, legal-ball count, extra type, and total runs. `event_payload` is a JSON object for the post-delivery replay snapshot. |
| `predictions` | Links a user to an over. One prediction per user and over. Checks restrict bucket, status, and known points to `0`, `3`, or `10`. |
| `chat_messages` | Links the sender to a match cycle. The composite match/cycle foreign key also guarantees the match exists through the cycle. |
| `ball_commentary` | One row per existing ball via `(match_id, seq)`. The source can be `ai` or `fallback`. |
| `innings_summaries` | One row per existing innings. A guarded JSON check requires an array of exactly three highlights. The final sequence must be positive and the source is checked. |
| `outbox_events` | Match-owned events with a unique dedupe key, JSON object payload, nonnegative attempt count, and timestamps for availability, lease, and publication. |

Entity IDs use UUIDs, delivery order uses `bigint`, scoring counters use integer types, and instants use `timestamptz`. The ball timestamp uses `clock_timestamp()` at insertion as an approximation of commit time. SQL `CHECK` constraints validate allowed states and row-level bounds. Nullable fields represent facts that have yet to occur. The match pointer is added after both sides of the foreign key exist. `ON DELETE RESTRICT` protects referenced history. The summary constraint checks JSON type before measuring array length, so invalid JSON shapes yield a constraint error. The seed uses parameterized inserts with conflicts targeted at fixture IDs. A name collision with a different ID during insertion rolls back the transaction.

### Indexes and access paths

- PostgreSQL builds indexes for primary keys and unique constraints. These cover email lookup, team rosters by the `(team_id, name)` prefix, latest cycle by a backward scan on `(match_id, cycle_no)`, replay by `(match_id, seq)`, over history by the delivery-position key, and uniqueness on predictions and outbox dedupe keys.
- `balls(cycle_id, innings, seq)` supports sequence ranges within an innings. The delivery-position key already covers `(cycle_id, innings, over_no)`.
- `predictions(cycle_id, user_id)` supports cycle leaderboards and user lookups within a cycle. `predictions(cycle_id, innings, over_no)` supports reading predictions for a specific over. The unique user-first key serves other leading-key lookups.
- `chat_messages(match_id, created_at, id)` supports stable paging when messages share a timestamp. The partial outbox index on `(available_at, created_at)` includes unpublished rows for dispatcher polling.
- Additional foreign-key and JSON indexes can be assessed once the queries exist. Extra indexes increase writes on each delivery or event.

Stage 2 will serialize delivery writes with a match-row lock and make sequence contiguous by updating the ball, score, sequence, and outbox together. Later milestones determine player eligibility, free-hit policy, prediction state transitions, replay delivery, and AI grounding.

## Authentication and authorization

The auth router validates requests with shared Zod schemas before database work. Signup hashes the password asynchronously with bcrypt cost 12 and inserts a `fan` using a parameterized query. The database arbitrates duplicate signup through the canonical email key. Login checks the stored hash, using a dummy digest at the same cost when an account is missing, and responds with an explicit user projection.

The server signs tokens containing the user ID, issuer, audience, and expiry. The middleware verifies these claims and HS256, then queries the account by ID for its current role. Role guards return `403` for signed-in users with the wrong role and `401` when valid authentication is missing. The explicit admin command uses the same hashing and insert code, with `admin` set within the command. The unique email conflict path preserves the stored credentials and role.
