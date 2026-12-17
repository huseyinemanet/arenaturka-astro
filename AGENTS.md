# ArenaTurka Astro operations

- Before starting any new feature, change or fix, read [DESIGN_INTENT.md](DESIGN_INTENT.md). Follow its design intent, reuse existing components and document intentional design decisions or exceptions in the same change. For non-UI work, consider user-visible states and behavior; do not claim visual verification from build/test results.

- Production is https://arenaturka.com. The old forum and astro subdomain are retired.
- Read OPERATIONS.md before deployments, backup changes or server cleanup.
- For Drive backup diagnosis or recovery, read docs/ARENA_YEDEK_KURTARMA.md and docs/DRIVE_BACKUPS.md. Restore into isolation and verify before replacing live data; never print recovery keys.
- Inspect current server source and running image before changing a deployed build. Preserve concurrent edits.
- Use one compose.yaml, production origin at build and runtime, and an isolated database for tests. Do not accumulate override files or build artifacts on the server.
- Preserve production data and private environment files. Keep only the current and one previous Astro runtime image after verified deployment.

- Do not retain site backup archives on the server. Keep SERVER_BACKUPS=off. The authorized Drive backup timer uses RAM-only staging and Restic over Rclone, retaining seven verified daily offsite snapshots; see docs/DRIVE_BACKUPS.md. Preserve the independent Mac exports and their two verified archives. Do not recreate maintenance snapshot retention.

- Deploy only with `python3 /opt/arenaturka-astro/deploy/release.py` after reviewing the current server source. Never derive a new release FROM an existing application image. Both Dockerfiles must remain equivalent independent builds. Do not use historical per-change deploy scripts.

- `astro-cms` is the application Git repository. Canonical origin is `https://github.com/huseyinemanet/arenaturka-astro.git`; local and production main must agree. Preserve both baseline branches. Never force-push, overwrite uncommitted production edits, or commit data/private env files.
- Before release, commit and push reviewed source; only fast-forward a clean production checkout. Release requires full tests, typecheck and production build via `npm run verify:release` plus Python deployment tests. Never bypass failing gates. Image selection is ignored deploy/runtime.env; do not rewrite tracked compose.yaml for releases.

- Production starts through scripts/start-production.mjs, supervising separate web, job-worker and mail-worker processes in one image. Keep durable job/checkpoint writes atomic with each bounded content batch; never move heavy work back into HTTP handlers. Preserve leases, metadata versions and concurrent-editor checks. Worker health and candidate queue execution are mandatory release checks.
- Do not reintroduce full online VACUUM, server maintenance snapshots, or source-snapshot deployment. See docs/BACKGROUND_JOBS.md for current queue contracts and REFACTOR_PLAN.md for historical stages.

- All schema changes belong in new numbered, SHA-256 registered files under src/lib/migrations; released files/checksums are immutable. Never add feature-import/request-time DDL, stamp an incompatible database or rewrite its migration ledger. See docs/SCHEMA_MIGRATIONS.md.
- Startup must migrate under SQLite BEGIN IMMEDIATE in one transaction before web/worker start; prepared children verify only. The Git release requires live-copy upgrade/data-preservation and previous-image compatibility tests on the same upgraded copy before switching. Keep migrations compatible with the current production image; image rollback retains upgraded data.

- Haber/page HTTP mutations must use the version submitted by the rendered editor/list and withContentWrite. Never substitute the current DB version, force-save stale data or reset version counters after deletion/ID reuse. Keep content, tag/slug changes and history atomic. See docs/CONTENT_HISTORY.md.
- History restore requires admin CSRF, explicit confirmation and a fresh current version; restore as a new draft while retaining prior saved history. Keep HTTP conflict/history and previous-image trigger checks mandatory in release.py.

- Media metadata saves, revision restores and propagation undo must use the editor's captured alias-aware token. Never refresh a token on behalf of a stale submission. Render fields/token from one read snapshot. See docs/MEDIA_HISTORY.md.
- Record propagation receipts and checkpoints in the same bounded transaction. Undo must compare entity versions, preserve later edits and report skipped records. Keep real HTTP media conflicts/history/undo and previous-image trigger checks mandatory in release.py. Never reinterpret an undo checkpoint as normal propagation.

- Member registration/recovery and account approval must commit token changes and encrypted mail enqueue in one synchronous transaction. Never swallow an enqueue failure or invalidate a usable link without accepting replacement mail. Preserve indistinguishable responses for known/unknown addresses. See docs/MEMBER_MAIL.md.
- SMTP belongs only to the separately supervised mail worker. Keep SMTP credentials out of web and content-worker environments. Preserve lease-owner checks, original capability deadlines, redacted status/history and admin CSRF on retries. Full-queue, crash/restart and recovery checks are mandatory in release.py; never send release-test mail to production recipients.

- Member identity editor/profile/password/list mutations must submit their captured identity version; compare under BEGIN IMMEDIATE. Never refresh a stale token or bypass a 409. Approval requests and both mailbox stages must keep the captured version, session binding and atomic mail enqueue. See docs/MEMBER_IDENTITY.md.
- Identity versions and bounded value-free audit are trigger-backed, including previous-image writes. Keep actor context and mutation in the same transaction. Never store password/hash, old email, Google subject, session or approval-token values in audit. Administrative email replacement requires fresh mailbox verification even when returning to a prior address.
- Keep candidate-image member identity race/rollback tests, actual HTTP conflicts/form preservation/auth/CSRF checks and previous-image trigger verification mandatory in release.py. Publish only through the existing Git release entrypoint, retaining current data and both verified images.

- All password hashes/verifications must await the shared bounded password pool, never run crypto in web/content/mail processes or add a separate unbounded queue. Pass Request.signal and one flow deadline; recheck before committing tokens/credentials/sessions. Never persist or log password job payloads. See docs/PASSWORD_CAPACITY.md.
- Keep one computation child, eight waiting slots, deadline/cancellation/kill recovery and original hash formats intact. Site Health and private password-capacity API expose counts only. Candidate-image load/disconnect/restart tests and real process isolation are mandatory release gates; never run fault injection against the live container.

- Web SQLite must use busy_timeout=0. Await the shared bounded database admission at atomic synchronous transaction boundaries; never replay handlers/network/file/password work, await inside an open transaction or refresh captured versions after waiting. Preserve rollback and post-wait authorization checks. See docs/DATABASE_ADMISSION.md.
- Error logging must remain a bounded, redacted, best-effort deferred queue, never a request-level SQLite wait or recursive failure log. Expose overflow/timeouts. Keep candidate HTTP contention, responsiveness, saturation, disconnect cancellation, no-partial-write and recovery gates mandatory in the existing Git release.py; fault injection must never target live data.

- Browser automation and visual tests must follow automation/BROWSER_RESOURCES.md: one active navigation, at most 3 automation-used pages total, reuse sessions and tabs, and immediately close owned resources on every exit. Never terminate unrelated user sessions.

- ArenaTurka writing rule: never use circumflex-accented Latin letters in site text. Use plain equivalents (a, i, u and corresponding uppercase letters). This applies to headlines, body text, excerpts, metadata, captions, interface text and future editorial output. Preserve functional URLs, identifiers and immutable migration/history evidence. See docs/WRITING_STYLE.md.
