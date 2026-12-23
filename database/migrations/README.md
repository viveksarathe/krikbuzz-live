# Migrations

Run `npm run db:migrate` before seeding or starting processes that use the domain tables. `0001_initial_schema.sql` adds the tables described in [Architecture](../../ARCHITECTURE.md).

The runner serializes concurrent runs with a PostgreSQL session advisory lock. It commits each migration and its `schema_migrations` record in one transaction. Applied files are immutable and tracked by SHA-256. Further schema changes go in a new numbered file.
