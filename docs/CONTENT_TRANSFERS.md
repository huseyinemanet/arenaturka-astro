# Content transfers

`/admin/icerik-aktarimi` is the fifth Site Health tab. The old `/api/export` redirects here; it no longer buffers or exposes a whole-library JSON document. All routes require the existing administrator session. Mutations require Origin validation and `X-CSRF-Token`; DB admission rechecks authority before writes.

## Package and limits

A `.arena` file is a content-only SQLite container, format `arenaturka-content-v2`. Its four exact tables contain a manifest, ordered JSON records, file metadata and 256 KiB binary chunks. No SQL from a package is executed. Read-only inspection rejects unexpected schema objects, oversized records, corrupt digests, missing dependencies, unsafe filenames and unsupported image signatures. It never fetches document or media URLs. The package is uncompressed; there is no archive extraction or decompression expansion.

Limits: 500 MiB per package, 4 MiB per upload request, 2 MiB per content record, 100 MiB per image, 200,000 records and three active transfers. Disk checks reserve space for pending work. Chunk SHA-256 digests and offsets make retries idempotent. The browser verifies previously accepted chunks when resuming the same file; losing an HTTP response does not require restarting the upload.

Exports include selected news/pages, categories, tags, media metadata and album membership. Local image binaries are optional. No member accounts, member email fields, password hashes, sessions, provider credentials, partnership payment data, comments, poll votes or internal content history enter the package. This is content transport, not a full system backup. Legacy JSON/WordPress imports require a separate converter and are intentionally not accepted as `.arena` files.

## Worker and consistency

Existing supervised background workers handle `maintenance` operations `content-export`, `content-check` and `content-import`. Additive migration 0016 registers private transfer/upload/checkpoint tables and permits reader 15. Old workers fail unsupported transfer jobs without changing content; upgrading back permits retry. There is no new provider or scheduler.

Export uses Node's asynchronous SQLite backup into a private transient snapshot, then bounded keyset reads and file chunks. A process-owned file lock prevents a stale lease owner from concurrently changing package files; dead-owner locks are recoverable. No long-lived live read transaction pins the application WAL. Snapshot and output directories are private; the full snapshot is removed before the content-only package becomes downloadable. Actual package bytes are shown on completion; downloads stream and support byte ranges.

Uploads are immutable individual chunks. Worker assembly syncs each chunk before atomically advancing its checkpoint, then removes the redundant upload chunk. Validation stores a preview without writing target content. Approval submits the captured preview version and the explicitly selected local author. Imported posts and pages are drafts; pages are hidden from the footer. Sponsored posts are reported for manual review, not silently converted to ordinary publications.

Import uses bounded transactions and atomic content/history/checkpoint receipts. New records call `withContentWrite` with a savepoint inside the worker's lease-checked transaction. A rolled-back chunk has no committed content or advanced checkpoint. Existing records are skipped; concurrent edits are preserved. A destination deleted after preview is not resurrected. New slug collisions are skipped, missing dependencies are reported and tag/album/media IDs are remapped. Account roles and publication/payment approval are never imported.

Completed chunks remain committed on cancellation/failure. Retry resumes the recorded checkpoint rather than recreating completed records. Stopping leaves existing user edits intact. Upload requires the tab to stay open; validation and import continue in the worker after it closes. Cancelled imports and completed imports release private package files; downloadable exports and unapproved previews expire after 24 hours. Worker cleanup removes only transfer-owned temporary files, then prunes staging receipts in bounded batches. Production media and unrelated runtime data are preserved.

## Verification

`npm test` includes API authentication, idempotent chunks, export privacy, preview isolation, repeated imports, ID remapping, draft/history preservation, stale approval, chunk rollback/retry, cancellation, deleted-destination protection and previous-reader compatibility. `node scripts/check-content-transfer-large.mjs` runs a separate ~491 MiB valid-package upload/validation check with measured peak RSS and zero destination content writes; its directory is always removed. Local preview uses the existing credential-free development environment with a content worker, never a mail worker.

Production publication still requires the canonical Git release entrypoint and every existing migration, previous-image, worker, contention and HTTP release gate. No deployment or data restore is performed by installing this feature locally.
