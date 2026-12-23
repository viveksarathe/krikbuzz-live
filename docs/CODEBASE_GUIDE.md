# Krikbuzz Live codebase guide

## Match initialization (M2.1)

`initializeMatch(pool, matchId)` is the match module's entry point. The current caller is `tests/integration/match-initialization.test.js`. The Express server and worker entry points will call it in later slices.

| File and function | Caller | Inputs and output | Responsibility |
|---|---|---|---|
| `apps/api/src/modules/match/service.js` — `initializeMatch` | Match initialization integration suite | PostgreSQL pool and text match ID. Resolves to `{matchId, cycleId, cycleNo, lastSeq, created}` or `null` for an unknown match. Rejects inconsistent active-cycle state, incomplete squads, a missing opening bowler, or SQL errors. | Owns the transaction, decides whether to reuse or create a cycle, and selects the opening lineup. |
| `apps/api/src/db/pool.js` — `withTransaction` | `initializeMatch`, the demo seed | Pool and async function receiving one checked-out client. Resolves to the callback result after `COMMIT` or rejects after rollback. | Keeps every query in one transaction and releases the client. |
| `apps/api/src/modules/match/repository.js` — `lockMatch` | `initializeMatch` | Transaction client and match ID → match row or `undefined`. | Locks the match row with `SELECT ... FOR UPDATE`. |
| Same repository — `findActiveCycles` | `initializeMatch` | Client and match ID → up to two scheduled or live cycle rows with `id` and `cycle_no`. | Finds the active cycle and gives the service enough information to reject duplicate or mismatched state. |
| Same repository — `listSquadPlayers` | `initializeMatch` when creating a cycle | Client and team UUIDs → player IDs, team IDs, and roles ordered by player UUID. | Supplies the deterministic lineup and the roster for stat rows. |
| Same repository — `insertCycle` | `initializeMatch` when creating a cycle | Client plus `cycleId`, `matchId`, and decimal `firstSeq` → inserted cycle ID and number. | Allocates the next cycle number and inserts a live cycle starting in innings 1. |
| Same repository — `insertInnings` | `initializeMatch` when creating a cycle | Client plus cycle, team, striker, non-striker, and bowler IDs → completion. | Creates a live first innings and scheduled second innings with batting and bowling teams reversed. |
| Same repository — `insertOpeningOver` | `initializeMatch` when creating a cycle | Client and cycle ID → completion. | Inserts an open first over for innings 1. |
| Same repository — `insertPlayerStats` | `initializeMatch` when creating a cycle | Client, cycle ID, and all squad player UUIDs → completion. | Inserts zero-initialized player stats for both innings in one statement. |
| Same repository — `activateMatch` | `initializeMatch` when creating a cycle | Client, match ID, and cycle ID → completion. | Updates the match's current-cycle pointer, status, and timestamp while preserving `last_seq`. |
| `database/seeds/demo.js` — `fixtureId` and the seed script | `npm run db:seed`, initialization integration suite | Local database configuration and built-in fixture keys → stable team/player UUIDs and a scheduled `demo` row. | Supplies the synthetic squads. The seed preserves existing match state on a rerun. |

### Execution flow

1. `initializeMatch` enters `withTransaction` and calls `lockMatch` before inspecting cycles. Two callers targeting the same match serialize on that row. The second sees the first caller's committed state.
2. An existing scheduled or live cycle is returned with `created: false` when it matches the active pointer. A missing match returns `null`. An inconsistent active pointer or duplicate active cycles raises an error.
3. For a new cycle, the service loads both 11-player squads. The home team bats first. Its first two UUID-ordered players open, and the first away player with role `bowler` bowls. The cycle's `first_seq` is `last_seq + 1`, calculated with `BigInt`. The return field `lastSeq` is a decimal string.
4. The repository inserts the cycle, both innings, the opening over, and stats, then updates the match pointer. The second innings stays scheduled with player positions unset. The innings and over sequence fields are populated when deliveries exist.
5. `withTransaction` commits all changes together. A failure at any point rolls back the cycle, innings, over, stats, and pointer. The tests inject a real PostgreSQL trigger failure at the pointer update to verify rollback after the earlier inserts.
