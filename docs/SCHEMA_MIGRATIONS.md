# SQLite schema migrations

Application source lives in this Git repository. Follow AGENTS.md and OPERATIONS.md: commit and push reviewed main to https://github.com/huseyinemanet/arenaturka-astro.git, fast-forward a clean server checkout, deploy only with `python3 /opt/arenaturka-astro/deploy/release.py`. Never edit production schema manually or deploy historical scripts.

## Startup and history

`src/lib/migrations/manifest.json` lists contiguous numbered `.mjs` migrations and SHA-256 checksums of their exact bytes. Migrations 0001–0006 adopt existing installations and initialize empty databases. Existing records and initialization flags are retained. Frozen bootstrap values live inside the checksummed files, without imports of mutable application defaults.

`node scripts/migrate.mjs` verifies every file, acquires SQLite's cross-process write lock with BEGIN IMMEDIATE, validates the applied ledger, then applies all pending migrations and their ledger records in one transaction. Lock acquisition waits up to 30 seconds. A failure rolls back the whole pending batch. `schema_migrations` stores version, name, checksum, minimum supported reader version and applied time; PRAGMA user_version must agree. Future versions without an explicit compatible reader contract, gaps, modified known files and modified known ledger entries stop startup. No stamping, automatic repairs or destructive resets are permitted.

Production supervisor completes the migration subprocess before spawning web or worker. Both children receive ARENA_SCHEMA_PREPARED=1 and verify schema without running DDL. Direct development/test imports use the same migration engine. Feature modules and request handlers must never initialize or alter schema. `node scripts/migrate.mjs --check` is read-only and exits unsuccessfully unless all migrations match.

## Adding a change

Add the next numbered migration with synchronous `export function up(db)`. Append its version, filename, minimumReaderVersion and lowercase SHA-256 digest to manifest.json. For example, additive migration 0007 may declare minimumReaderVersion: 6 to retain support for the reader shipped with 0006. A breaking 0007 requires reader 7 and will fail the previous-image gate until compatibility is addressed. Existing migration files and checksums are immutable once released; a correction requires another migration. Do not import mutable application modules, run network calls, use asynchronous work, or open nested transactions inside up(). The engine owns the transaction. Never disable the manifest or rewrite old ledger rows to make a release pass.

Older readers verify their known checksum prefix and every applied migration's declared minimum reader. They leave a compatible newer ledger and user_version untouched and never rerun migrations or stamp a lower version. Compatibility declarations are enforced by the actual previous-image runtime gate, not trusted as a replacement for testing.

Use additive, backward-compatible changes so the current production image can run the new schema. Separate a destructive change into later reviewed releases after its compatibility window. Avoid long data rewrites at startup; use bounded background jobs for heavy backfills. Preserve published content, credentials, sessions and queue/checkpoint records.

## Required validation and release

`npm run verify:release` includes migration tests in the full suite, typecheck and a production build, using isolated data. Tests cover legacy adoption, checksum enforcement, transaction rollback, prepared-child refusal and simultaneous processes. Python deployment tests also verify that failed upgrade/compatibility checks block release.

After building, release.py copies the current live SQLite database online into disposable RAM storage under /dev/shm. It runs candidate migrations before web or worker, compares hashes of every pre-existing table's projected rows, and checks the ledger. New columns/tables are allowed; existing values and rows must remain identical. An intentional data transformation needs its own reviewed preservation validator before it can pass this gate; do not bypass it.

The candidate must pass public/authenticated write, origin/CSRF, manifest, core and real worker checks. After stopping it, the previous immutable image runs against that same upgraded copy and must pass public/authenticated write, origin/CSRF and a newly submitted worker job. A final candidate read-only ledger check must still pass. Both upgrade and previous-image compatibility are mandatory before switching production, and their migration manifest is recorded in ignored release-state.json.

Live startup then migrates the original persistent database in place. Post-switch checks verify SQLite integrity, ledger, health, database inode and private environment hashes. Image rollback retains the upgraded data. No down migration or automatic database restore runs; a failed compatibility gate leaves the current live image untouched. RAM copies and test containers are removed after checks. Current and previous verified runtime images remain available.

Reader compatibility must be explicit for future migrations: an additive migration can retain support for the previous reader, while a breaking migration must require a newer reader. Tests must exercise both cases so that version checks do not prevent every future additive upgrade from passing the previous-image gate.
