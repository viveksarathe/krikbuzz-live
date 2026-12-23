# Seeds

Run `npm run db:migrate` followed by `npm run db:seed`. The seed inserts Harbor XI, Summit XI, their synthetic squads, and a scheduled `demo` match with sequence zero and no current cycle. The command uses `DATABASE_URL`.

All inserts share one transaction. Stable fixture IDs make reruns safe and preserve an existing match row, including its status, sequence, current cycle, and update time. If a fixture name is held by another ID when inserting a missing row, the transaction fails and rolls back its inserts.

Admin provisioning is pending the authentication slice and will use a separate command.
