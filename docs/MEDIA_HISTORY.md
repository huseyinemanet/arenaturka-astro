# Media versions, history and reversible propagation

Use the canonical Git workflow in AGENTS.md and OPERATIONS.md. Production releases run only deploy/release.py. Migration 0008 is additive, checksum registered and compatible with reader 7; startup applies it before web/worker start. Existing media and article values are preserved.

## Editor contract

A media editor renders fields and a version token from one SQLite read transaction. The token covers the selected record, all transitively shared delivery aliases, their persistent counters and latest job IDs. Every metadata save, history restore and propagation undo must submit this captured token. Under BEGIN IMMEDIATE, a missing/stale token returns HTTP 409 before changing data or queue state. Never replace a missing token with the current token. JSON conflict feedback preserves the unsaved form and offers a current editor in another tab.

Triggers capture existing records as baseline history and record subsequent metadata/provider identity changes, including worker and previous-image writes. The last 50 metadata snapshots contain title, alt, caption and private description; provider files/URLs are not replaced by history restoration. Deletion purges metadata history, but keeps a counter tombstone against reused IDs. History is admin-only, escaped, and excluded from job status responses. Restore requires CSRF, explicit confirmation and a fresh token; it creates a new saved version and queues normal propagation. Empty fields are preserved.

## Propagation undo

A save and its queue entry/root undo receipt commit together. Each bounded worker batch records the prior alias metadata or exact article HTML, the resulting entity version and its checkpoint in the same transaction. Receipts cover only actually applied changes. Latest 50 operation IDs per source media retain undo receipts; older terminal-job receipts are removed on a later save. Active jobs are preserved. Pre-0008 operations have no undo receipts and cannot be undone through this feature.

Only the selected record's latest propagation can be undone. Undo requires admin CSRF, explicit confirmation and a fresh alias-aware token. It supersedes unfinished source work, runs in the separate worker in batches of at most 20 and resumes from durable checkpoints. Each receipt is consumed atomically with its restored/skipped outcome. Exact HTML returns only when the current article version still matches the version written by that propagation. Later edits, deletions, ID reuse and newer alias operations are preserved; restored and skipped counts appear in the job result. Publication status, dates, author and tags stay unchanged. Article history captures undo writes, too.

This deliberately does not apply a global old database snapshot. Historical metadata restoration and propagation undo have different effects: restoring metadata starts a new propagation using that metadata; undo restores the individual pre-operation values of eligible aliases and articles. A newer propagation prevents undoing an older operation from a stale page. Inspect current metadata/history before choosing another restore.

Image rollback retains schema, history, receipts and queue state. The previous image's writes still advance trigger counters, but its old UI lacks conflict guards. An older worker fails safely on the dedicated media-rollback checkpoint before applying undo changes; retry it using this or a newer image. Never reset a rollback checkpoint to a normal propagation stage. A rollback request must remain intact across restart or image rollback.

## Mandatory verification

The full npm suite includes media-history.test.ts: stale/missing/alias guards through actual handlers; CSRF/confirmation; exact history restoration; full/partial undo; later editorial changes; ID reuse; bounded batches; failed-chunk recovery; trigger capture and history retention. The canonical release additionally submits real HTTP editor conflicts, alias conflicts, history restores and propagation undo to a candidate using a disposable upgraded live-data copy, verifies preserved later edits and runs previous-image media writes against the same upgraded database. Any failure prevents switching production. Keep full tests, typecheck, production build, data preservation and previous-image checks mandatory.
