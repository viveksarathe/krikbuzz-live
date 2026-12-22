# Migrations

Stage 0: only the migration runner is present. Stage 1 will add the domain schema as numbered SQL files, e.g. 0001_initial_schema.sql. Each applied file is immutable and tracked by SHA-256; add new migrations rather than modifying old ones.
