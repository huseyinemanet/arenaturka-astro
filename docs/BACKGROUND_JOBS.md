# Maintenance and media jobs

This is current application architecture. Follow the Git workflow in AGENTS.md and OPERATIONS.md; the canonical private SSH origin is https://github.com/huseyinemanet/arenaturka-astro.git. Historical performance and refactor notes describe their own checkpoints.

## Execution and state

The production supervisor runs the web entrypoint and scripts/background-worker.mjs as separate Node processes. They share only the WAL SQLite database and the existing data directory. The worker receives a minimal environment without provider credentials. A child failure terminates its sibling and exits the container; Compose restarts the unit. Both processes therefore switch and roll back with the same image.

background_jobs records queued, running, succeeded and failed work, progress, checkpoint, result and a redacted error code. The status response never includes payloads, lease owners, internal checkpoints or private library notes. Only authenticated administrators can read it; retry requires CSRF. background_worker_state contains the worker PID and heartbeat. A unique running-job index plus renewable owner lease prevents concurrent consumers from applying the same work. Stale owners cannot commit. Interrupted work resumes from its last committed checkpoint; repeated crashes eventually produce a visible failure instead of an infinite loop.

## Chunk contracts

Media saves update the selected library record and enqueue a versioned job in the same short transaction. Queue-capacity rejection rolls back both. Alias closure is discovered with bounded keyset scans, followed by alias metadata batches and article batches. A newer save supersedes older work. Alias versions ensure overlapping aliases converge to the newest queued values. Article parsing occurs outside write transactions. Current content and title are rechecked inside each commit, so simultaneous editor changes are re-read and preserved. Content, search text and checkpoint advance atomically. All publication states are included; publication/edit timestamps stay intact.

Search rebuilding uses the same bounded article cursor and optimistic checks. Cleanup deletes up to 100 eligible rows per step, preserving persistent sessions (expires_at=0), active sessions and content. Counts and integrity checks advance by rule/table. Online optimization refreshes bounded statistics and performs incremental vacuum only on databases already using incremental auto-vacuum. It never runs full VACUUM against interactive writers. Cache clear signals a persisted generation to web caches. No server backups are introduced.

The normal batch limit is 20 content/media rows. Initial high-water IDs bound scans; jobs never load the complete article or media library into a web request. A single unusually large article or a native per-table integrity check still runs as one worker step. Earlier successful chunks remain applied if a later chunk fails. The UI reports failure and offers resume; it does not claim the entire propagation was atomic.

## Release and verification

The existing release.py entrypoint and Git gates remain mandatory. The candidate uses an isolated database, exercises authenticated enqueue/status and checks completion by the real worker. Docker health checks require both web and worker. Tests cover authentication/CSRF, capacity rollback, lease exclusion/takeover, stale-owner rejection, crash recovery, failed-chunk retry, superseded metadata, alias convergence, concurrent editing, all publication states, session cleanup and real worker-process restart.

Root workspace AGENTS.md and README.md route future work into this application repository. Root workspace historical artifacts remain outside Git; only application source, tests and current documentation belong in this repository.

For local development, run `npm run dev` and `node scripts/background-worker.mjs` in separate terminals with the same isolated DATA_DIR. Production and local production-build validation use `npm start`, which supervises both processes. Maintenance count/integrity details and changed-article totals are shown in each job card; a completed check that finds issues is labelled as a finding rather than a clean pass.

Media version/undo extension: see MEDIA_HISTORY.md. HTTP metadata writes now require a captured alias-aware token and inspect the alias identity/version projection; article scans remain in the worker. Batches persist undo receipts alongside the checkpoint. Undo uses a dedicated checkpoint stage, verifies written entity versions, skips later edits and reports restored/skipped counts. Do not move undo into a request handler or reinterpret it as normal propagation in an older runtime.

Member email delivery runs in its own third process with a separate encrypted outbox, lease and health contract. SMTP credentials never enter web or this content/maintenance worker. Follow MEMBER_MAIL.md for atomic capability submission, queue capacity, retry and release checks.


## Incremental storage maintenance

Optimization measures logical SQLite size (`page_count * page_size`, including
committed WAL pages), not the physical WAL/SHM files. Each bounded vacuum and
its reclaimed-byte count/checkpoint commit under the job lease in the same
transaction. A failed checkpoint rolls back the reclamation. Results display
before/after bytes, the sum reclaimed inside vacuum steps and remaining free
pages; concurrent writes can make net size change differ from reclaimed bytes.
At most eight 64-page steps run per click. Result details open automatically.

The initial NONE-to-INCREMENTAL conversion is deliberately not a schema migration
or a startup/HTTP operation. `sudo python3 deploy/enable-incremental-vacuum.py`
rehearses on a RAM-only copy. The explicit `--apply` operation holds the deployment
lock, checks runtime health, stops the container (all three application writers),
converts a fresh RAM copy, checks integrity/foreign keys and compares every typed
stored value, schema, migration ledger and sequence before transactional SQLite
backup into the existing database inode. Implicit SQLite rowids may be renumbered;
explicit primary keys and all stored columns remain identical. A RAM original is
kept until database verification and the existing container is restarted on exit.
Take and verify a fresh independent Mac recovery backup immediately before apply;
verify full runtime health and HTTPS afterwards. Do not run other database writers
while the runtime is stopped. No persistent server archive is created.

The release gate converts its isolated live-data copy before running both candidate
and previous-image tests; full online VACUUM remains prohibited. Existing releases
continue to use release.py exclusively. Storage conversion does not publish code.
