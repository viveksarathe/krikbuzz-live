# Seeds

Run `npm run db:migrate` followed by `npm run db:seed`. The seed inserts Harbor XI, Summit XI, their synthetic squads, and a scheduled `demo` match with sequence zero and no current cycle. The command uses `DATABASE_URL`.

All inserts share one transaction. A schema-scoped advisory lock serializes concurrent demo seed commands. Stable fixture IDs make reruns safe and preserve an existing match row, including its status, sequence, current cycle, and update time. If a fixture name is held by another ID when inserting a missing row, the transaction fails and rolls back its inserts.

## Admin provisioning

After migration, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` through a secure environment or private `.env` file, then run `npm run db:seed:admin`. The command normalizes email, validates the same password bounds as signup, and stores a bcrypt hash. A repeated run for an existing admin reports that credentials were preserved. If the email already belongs to a fan, the command exits with an error and preserves the fan. The command is for account creation. A deliberate password rotation workflow is separate.
