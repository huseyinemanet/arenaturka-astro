# ArenaTurka production

Canonical origin: https://arenaturka.com. Host Nginx selects the active loopback web slot using /etc/nginx/conf.d/arenaturka-active.conf. Compose project: arenaturka-astro. Persistent data: /opt/arenaturka-astro/data. SMF, FAM, Nucleo and the old operations panel are retired.

Independent external availability monitoring is configured in UptimeRobot (five-minute
HTTPS checks, down/recovery email to hsynemanet@gmail.com). See
docs/EXTERNAL_MONITORING.md for the existing monitor, verified delivery and limits.

The five service memory limits total 1792 MiB on the 4 GiB host. Keep the isolated release runtime ceiling aligned in deploy/release.py. This is a ceiling, not reserved memory; retain host headroom for Nginx, builds and RAM-only backup staging. Check cgroup memory events, swap activity and host available memory when investigating pressure, not only Docker's working-set display.

Before previous-image runtime compatibility checks, the candidate must finish the copied catalog scan and due game matches within ten minutes. This additional read-only gate waits for real worker commits; it never changes queue state or production data. Failed or stalled catalog work blocks release. Existing old-image queue deadlines and compatibility checks remain unchanged.

Use one compose.yaml. Both builds and runtime require SITE_ENV=production and PUBLIC_SITE_URL=https://arenaturka.com. Every release uses the two-stage Dockerfile and starts from node:26.15.1-bookworm-slim, runs npm ci and npm run verify:release (full tests, typecheck, production build). Dockerfile.release is the same independent build for compatibility. Never use a previous application image as FROM or package a prebuilt dist into a previous release. Build cache may reuse identical inputs; it must never extend a release image chain.

Before deployment, fetch canonical origin in both Git checkouts and compare main, the working trees and running image revision. Preserve concurrent edits in Git; never copy a source snapshot over production. Only fast-forward a clean production checkout to reviewed origin/main and verify source hashes. Build outside the active application directory, test with an isolated SQLite copy, then warm the inactive web slot and replace the independent workers once. Keep the current and one previous Astro image. Remove temporary packages, build directories and obsolete overrides after verification. Do not accumulate per-change Compose override files.

Keep .google-oauth.env, .cloudinary.env, and .r2.env private. R2 object credentials belong only in .r2.env; the startup supervisor passes them to the web process and excludes them from every worker. The existing Google OAuth redirect URI remains https://arenaturka.com/index.php?action=googleoauth;sa=callback and is handled by Astro. New registration is enabled through settings.member_registration_enabled. Members use Google or verified email/password; .member-mail.env supplies Brevo SMTP and a stable MEMBER_MAIL_QUEUE_KEY. Keep that queue key unchanged when rotating SMTP credentials. Public content is indexable; admin, API, authentication and search surfaces remain noindex.

No site backups are retained on the server. SERVER_BACKUPS=off disables maintenance snapshots. Mac exports run through SSH using RAM-only temporary files and retain two local archives (latest and previous verified recovery copy). The hourly Mac agent takes at most one daily backup when the Mac is awake. The authorized Drive timer additionally runs at 03:00 Europe/Istanbul with RAM-only staging and seven verified daily remote snapshots; see docs/DRIVE_BACKUPS.md. No persistent server backup archives are stored.

Rollback normally changes the image while retaining current data. Restore a database only deliberately, after backing up the current database, because a database rollback would discard later edits. The pre-cutover legacy archive is not a routine production rollback target.

Self-service account changes require a session-bound, single-use email approval (30 minutes). Email changes require approval of the current address and verification of the new address, unlink Google and revoke all sessions. Username history reserves previous names and redirects profile links. Account closure deactivates/anonymizes attribution, clears credentials and sessions, and preserves published content. The last active member administrator cannot close their account. Pending actions can be cancelled from /hesabim.

Member sessions have no server deadline (expires_at=0); existing unexpired sessions are upgraded. Browser cookies renew on authenticated requests within browser persistence limits. Explicit logout, session revocation, password recovery and identity changes continue to revoke sessions. Maintenance must exclude expires_at=0 when deleting expired member sessions.

For local validation, run `npm run verify:release`. Production must build its own artifact through release.py; local/prebuilt dist is never a deployment input. `node scripts/check-production-build.mjs` validates the generated canonical manifest. Runtime environment variables cannot repair an Astro manifest built for staging. Test a real same-origin POST through the proxy, plus foreign-origin and invalid-CSRF rejection, before replacing production.

The sole canonical host is arenaturka.com. Development defaults to that origin but stays noindex unless SITE_ENV=production. Do not add alternate production subdomains to OAuth, Analytics, media aliases or proxy config. To migrate an explicitly supplied retired host in editable content, preview `node scripts/rebase-stored-host.mjs --from-host HOST`, export affected rows to Mac, then apply with `--apply`. Historical archives remain evidence and are not deployment inputs.

Deploy reviewed server source with `python3 /opt/arenaturka-astro/deploy/release.py`. Do not deploy historical per-change scripts or override this command with ad hoc image layering. The script holds /tmp/arenaturka-deployment.lock, snapshots explicit source inputs outside the application directory, checks source hashes again before switching, and builds with --pull. The Nucleo credential is /root/.config/arenaturka/nucleo-license-key (directory 0700, file 0600); override with --secret-file when needed. It is supplied only as a BuildKit secret, never a Docker build argument, image ENV, runtime variable, command-line value or source file. Missing credentials stop before the production switch.

The candidate runs on a random loopback port with a disposable SQLite backup in the dedicated RAM-only /run/arenaturka_release tmpfs and no production credentials or production media mount. The build must pass the full npm test suite, Astro typecheck and canonical production build using `npm run verify:release`. The candidate must pass canonical manifest validation, runtime core tests, public routes/client asset, authenticated same-origin POST and foreign-origin/CSRF rejection. Only then does Compose recreate web. Host and public HTTPS smoke checks, SQLite quick_check and private-env hashes must pass. A switch/check failure restores the previous immutable image ID using the same persistent data; it never restores a database. Temporary test containers and source snapshots are removed on exit. A pre-switch failure leaves production unchanged and may leave a failed candidate image for diagnosis; the next verified release removes it.

After successful verification, deploy/release-state.json records the current and previous immutable image IDs. Cleanup removes only older arenaturka-astro-web tags and untagged images bearing ai.arenaturka.application=astro, preserving both IDs. No forced image removal, volume pruning, global system pruning, data deletion or private-env edits. Docker refuses images still referenced by other containers. After image cleanup, `docker buildx prune --force --max-used-space 1GB` targets 1 GB of private build cache; shared layers required by retained images may keep the reported total above this target. Active records and runtime image references remain protected. The --force flag here skips only the cache-cleanup prompt. Server dist is historical and is never a build input; deployed artifacts live in the image.


## Versioned source and mandatory release gates

Canonical source is the private GitHub repository `huseyinemanet/arenaturka-astro`.
Mac and production `origin` point to GitHub; `/opt/arenaturka-astro.git` is now a
read-only recovery copy. The old server-to-GitHub push timer is disabled and its
write key revoked. The replacement timer fetches GitHub branches, tags and notes
without force or deletion. See docs/GITHUB_DEPLOYMENTS.md and docs/GITHUB_COPY.md.

Push reviewed commits to GitHub. The `ArenaTurka CI and Release` workflow runs full
application and Python checks for main pushes and pull requests. To publish, run
that workflow on main with `publish` checked. A normal push never publishes.
Application verification (`Verify`) and Python deployment/recovery verification
(`Recovery`) run in parallel on separate GitHub runners. Push/PR always run both.
A manual run may reuse the latest successful main push for the exact same commit
and workflow, no more than six hours old; force_verify requires fresh tests.
Publish requires both full groups either in the current attempt or in independently
validated push evidence. The restricted host gateway rechecks exact identities,
test steps, freshness and intervening failures through GitHub's API,
refreshes the recovery copy, fast-forwards only a clean production main and invokes
`python3 /opt/arenaturka-astro/deploy/release.py` with the exact expected commit.
The deployment lock remains continuously held across source update and release.
All existing candidate/live-data/previous-image/security/rollback gates remain.

The current GitHub plan does not support protected branches for this private repo.
No paid upgrade was made: review before pushing remains operator responsibility;
manual publication and host gates are enforced independently. Never force-push,
overwrite concurrent edits, commit private data/env files, or push to the server
recovery repository. Preserve both baseline branches and release-attestation notes.
Local validation remains `npm run verify:release` plus
`python3 -m unittest discover -s deploy -p 'test_*.py'` before committing/pushing.

The release entrypoint requires clean main equal to canonical origin/main, checks every source input is tracked, runs the Python deployment tests, builds Dockerfile from the official Node base, and requires Dockerfile.release to be byte-identical as the equivalent independent-build entrypoint. The Docker build runs `npm run verify:release`: full npm test suite, typecheck, then production build, stopping on the first failure. Each gate uses disposable DATA_DIR, never the live database. The source and canonical commit are checked again before switching. The image carries org.opencontainers.image.revision and release-state.json records source_commit and passed gate names.

Compose is versioned and never rewritten during releases. The selected immutable image/tag lives in ignored `deploy/runtime.env` as ARENA_RUNTIME_IMAGE. For manual read-only Compose inspection use `docker compose --env-file deploy/runtime.env config` (the build-secret environment may require a placeholder for config parsing). The release entrypoint supplies this env-file automatically, including rollback. Keep deploy/runtime.env and deploy/release-state.json out of Git and build context. Rollback restores the web route and worker image selection while retaining current persistent data.


## Background jobs

Maintenance and media propagation run in the background service. Compose starts one instance per role, each from the same immutable image. Web retains its password subprocess. Worker exits trigger independent restarts. Keep background transfers single-owner, including during rollback.

The SQLite background_jobs table stores queue state, phase, processed/total counts, checkpoint, result and redacted error code. A single running-job lease prevents overlapping workers. Each content batch and its checkpoint commit together; expired work resumes after restart, with bounded crash recovery attempts. Administrators see progress and retry failed jobs in /admin/bakim and the media editor. Authenticated status GETs are private/no-store; retries require admin CSRF. The worker polls queued jobs, including when no browser page is open. Default content/media batches contain at most 20 records; cleanup deletes at most 100 eligible records per transaction. Keyset cursors and high-water IDs bound each scan.

Media library fields and enqueue commit atomically; HTTP 202 means fields saved and propagation queued, not that all articles are already updated. Alias discovery, alias metadata and article updates run as separate chunks. A newer metadata version supersedes stale work; optimistic checks against current article title/content preserve concurrent editorial changes. Publication status and publication/edit timestamps are retained. Failed chunks roll back their writes and checkpoint; earlier completed chunks remain recorded and retries resume from that point.

Online optimization uses bounded query-statistics work and incremental vacuum only when the existing database already supports it. It does not run full VACUUM or rebuild the database to enable auto-vacuum. Full file compaction requires a separately reviewed maintenance plan. Integrity checks run table by table; a native SQLite table check is one worker step. Cache clearing records a generation that the web process observes on subsequent requests, invalidating its in-memory image/version caches as well as the saved version cache. No maintenance snapshots or server site backups are created.

Docker health checks require a live worker PID, a recent durable heartbeat and a responding web server. release.py exercises queue submission and successful processing on the disposable candidate database before switching and verifies live web/worker health after switching. Existing image-only rollback retains persistent data, including queue records and checkpoints. On rollback to the pre-worker image, queued jobs remain stored but pause until a worker-capable image runs again. Do not delete queue tables during rollback.

## Schema migrations

The schema history is versioned with application code in src/lib/migrations: contiguous numbered modules, exact SHA-256 manifest, immutable released files. New schema work must append a migration in Git. Do not alter production tables manually or put DDL in feature modules. See docs/SCHEMA_MIGRATIONS.md for authoring and validation.

The production supervisor first runs scripts/migrate.mjs. SQLite BEGIN IMMEDIATE serializes concurrent migrators; all pending changes, ledger records and user_version commit atomically. On failure startup stops and the batch rolls back. Web and worker verify the prepared schema without applying DDL. Modified checksums, incompatible newer schemas and inconsistent ledgers fail closed. The six adoption migrations preserve current data and prior initialization flags.

The existing release.py entrypoint now requires migration upgrade and data-preservation checks on the isolated live database copy, then candidate runtime tests, followed by the previous immutable image's public/authenticated-write/worker tests against the same upgraded copy. The previous container is stopped before each replacement test. A final candidate ledger check detects changes by the previous image. Any failure prevents the live switch. release-state.json records schema manifest and both gate names. Live verification checks the migration ledger in addition to integrity, health, data inode and private env hashes. Rollback still changes only the image and retains upgraded persistent data; no automatic down migration or database restore occurs.

Each migration declares minimumReaderVersion and records it in the ledger. Previous readers validate their known checksum prefix and accept only explicitly compatible newer migrations, without changing user_version or applying any older DDL. Do not claim compatibility without the real previous-image gate passing. See docs/SCHEMA_MIGRATIONS.md.

## Content versions and history

Migration 0007 adds content version/history tables and triggers without changing existing content. All current editor/list mutations submit a captured version and compare it under BEGIN IMMEDIATE before writing. Missing/stale versions return 409 and retain the editor's unsaved form. Worker and previous-image writes also advance versions through SQLite triggers. Counter tombstones survive deletion so reused IDs cannot accept a prior entity's stale editor.

The editor lists the last 50 coherent saved states; the authenticated comparison page loads one selected body at a time. Confirmed, CSRF-protected history restoration uses the same conflict guard and creates a new draft. Current page ordering and original creation dates remain intact. Permanent deletion purges body history while retaining only its version-counter tombstone. See docs/CONTENT_HISTORY.md.

The canonical release.py now requires real HTTP post/page stale-save rejection, archive/trash protection and history restoration on the disposable upgraded live-data copy. Previous-image content writes must still be captured by the new triggers. These checks run before the production switch and are recorded as content-conflicts-and-history in release-state.json. All existing tests, schema/data-preservation gates and live health checks still apply. A rollback retains the upgraded database and history; the old image's HTTP UI itself still has its old behavior.

The newsroom endpoint `/api/newsroom/drafts` reuses this save path with the existing admin session (or the newsroom token), Origin and CSRF checks. It saves a draft or, only with an explicit `status: published`, publishes; it requires cover, tags and a related game, never schedules and never changes non-draft records. `/api/newsroom/game-profile` and `/api/game-import` let the token add catalog games and store their Turkish description and story; migration 0018 binds hashed event keys so retries replay instead of duplicating drafts. release.py requires the `newsroom-draft-endpoint` candidate gate. See docs/NEWSROOM_DRAFTS.md.

## Media versions and reversible propagation

Migration 0008 preserves current rows and adds media counter/history triggers plus per-job undo receipts. Media editors submit an alias-aware token captured with their fields in one read snapshot. Stale/missing tokens return 409 without saving or enqueueing. Admin-only history keeps the last 50 metadata states; confirmed restoration creates a new saved state and propagation. Trigger counters also cover worker/previous-image writes and retain deletion tombstones.

Propagation receipts record each changed alias and article atomically with its batch checkpoint. Confirmed undo supersedes unfinished source work and restores only records whose versions still match that operation; later edits remain intact and skipped/restored counts are visible. Article HTML returns byte-for-byte, without changing publication status or timestamps. Undo receipts retain the latest 50 operations per media on subsequent saves, preserving active work. See docs/MEDIA_HISTORY.md for retention and rollback contracts.

The Git release requires candidate HTTP media/alias conflicts, history restore and safe undo on the upgraded disposable live-data copy, plus previous-image media writes captured by new triggers. The gate is recorded as media-conflicts-history-and-undo. A previous image can read/write the upgraded database; its old UI lacks the new guards and its worker fails safely on an undo checkpoint. Resume failed undo with this or a newer image. Keep persistent data, private env files and both verified images intact.

## Member mail worker and atomic enqueue

Migration 0009 adds backward-compatible outbox metadata, lease ownership, bounded event history and mail-worker heartbeat. Registration/recovery token replacement and mail enqueue now commit together; a full queue or failed insert returns generic HTTP 503 and preserves the previous valid link. Known/unknown public addresses have equivalent enqueue probes and failure responses without sending unknown-address mail. Account confirmation also retains its current approval when the next email cannot be queued.

Production supervises web, content worker and the independent mail worker in one immutable image. Only the mail worker receives SMTP credentials; web receives the stable queue encryption key and an availability flag for enqueueing. Keep MEMBER_MAIL_QUEUE_KEY unchanged when rotating SMTP passwords. Content-worker environment isolation remains intact. Docker health requires all workers; SMTP unconfigured/failures/retries/near-capacity are visible through Site Health and /admin/bakim#epostalar. UI status means SMTP accepted, not proof of inbox delivery.

Admin retry requires CSRF, a still-valid encrypted capability and remaining original lifetime. Claims use renewable owner leases, deadline ordering, at most five automatic tries, bounded backoff and socket abort on shutdown/deadline. Preserve pending/failed encrypted jobs; completed/expired/revoked payloads are erased and finished metadata is bounded to 30 days/latest 2,000 records with 20 events per record. SMTP acceptance/crash can result in a duplicate message; links stay single-use. See docs/MEMBER_MAIL.md.

The existing Git release requires mail-atomic-capacity-and-recovery: candidate-image full-queue/rollback and process restart tests, real HTTP status/CSRF checks, existing schema preservation and previous-image compatibility gates. Tests use only isolated data and synthetic recipients. Previous-image rollback keeps readable queue data, but its older UI/timer lacks the new guarantees; resume the new image for atomic submissions and retry controls. Current data/private env files and both verified images remain protected.

## Member identity concurrency and audit

Migration 0010 adds durable member identity counters, last-100 value-free audit events and capability/version bindings without rewriting member data or token values. Member edits, group assignment, deletion, self-service profile/password and email/username/closure approvals compare captured versions transactionally. Stale/missing versions return 409; retain the submitted form and use a fresh page to reconcile. Both mailbox approvals keep the request's original version. Identity changes invalidate pending approval delivery. Administrative email replacement also clears password credentials so a previous verified address cannot silently regain access.

Authenticated administrators can inspect actor/time/operation/changed field names through the member menu's Kimlik değişiklik kaydı, `/admin/uye-kimligi/ID`. Audit holds no old/new identity values or authentication secrets, retains 100 events per member and does not provide identity restoration. See docs/MEMBER_IDENTITY.md.

Use Git main and the existing release.py only. Mandatory `member-identity-conflicts-and-audit` gates include candidate-image two-mailbox/stale-editor and separate-process conflict tests, actual HTTP profile/admin/list conflicts and retained input, audit access/Origin/CSRF checks, and previous-image writes captured by new triggers on the upgraded disposable data copy. Live upgrade preserves current data; rollback retains schema/counters/audit and changes only the image. The previous UI lacks the new guards; its later-created approvals need a new request after returning to the new image. Preserve private environment files and both verified runtime images.

## Shared password capacity

Production web owns one separate, credential-free Node process for all administrator/member password computations. One active job and eight waiting jobs share admission, with a 2.5 second total job deadline and 3 second credential-flow deadline. Saturation/timeouts/unavailability return generic 503 + Retry-After: 1; cancellations remove waiting work or kill/restart active computation. Password jobs remain RAM/IPC-only and cannot be durably retried. Existing hash formats and parameters stay compatible, and credentials/session/capability checks run again before commits. See docs/PASSWORD_CAPACITY.md.

The supervisor enables warmup in web only. Docker health also requires fresh redacted `.password-worker-health.json` operational state and a live computation process. Site Health and authenticated private/no-store `/api/password-capacity` show current bounded capacity and counters. The worker receives only NODE_ENV plus Node-internal IPC bookkeeping; `scripts/check-password-process.mjs` checks actual parentage and environment. No new private environment file or schema migration is needed.

Git release.py requires password-capacity-load-and-recovery alongside all existing gates: candidate-image pool/hash compatibility/deadline/cancellation tests, shared admin/member HTTP saturation with responsive public pages, real socket cancellation, killed-child recovery and process separation. Fault tests refuse to run against the live container. Previous-image compatibility and data-preservation gates remain required. Preserve persistent data, private env files and current/previous verified images; the previous image can read the same password records but lacks the new load protections.

## Web database lock admission

Web SQLite uses busy_timeout=0 with a shared 32-operation admission bound, a 1-second deadline including queue/backoff and at most 12 synchronous atomic attempts. Timers handle retries; Request.signal cancels queued/backoff work. Credential flow deadlines are shared with password work. Keep computations, uploads and other network work outside transactions; only fully rolled-back atomic operations may be replayed, always rechecking submitted versions and authorization. Workers retain their separate 100-ms lock policy; startup migrations retain startup-only locked transaction behavior.

Error records are redacted before enqueueing and written independently through a 128-record, 1-second best-effort RAM queue. Overflow, timeout and process exit may drop diagnostics; Site Health and admin-only private /api/database-capacity expose counts. Never await error persistence in HTTP or recursively log lock failures. No schema/private-env changes. See docs/DATABASE_ADMISSION.md.

Only the canonical Git release.py may publish. Its mandatory database-contention-and-recovery gate uses a disposable candidate database to require responsive public/error routes under an external writer lock, short-lock retry exactly once, rechecked stale versions, bounded saturation/deadlines, real socket cancellation, no late/partial writes and recovery after lock release. Keep full tests/typecheck/production build, all existing content/member/media/mail/password gates, upgrade preservation and actual previous-image compatibility. Image-only rollback preserves current data; the previous image retains its older lock-wait behavior. Preserve private env files and both verified images.

## Security patch baseline

Both independent stages use node:26.15.1-bookworm-slim. The release checks the candidate's actual Node version, then runs Trivy OS-package scanning separately from npm audit. A failed scan or fixable high/critical OS issue stops publication. The last verified report is ignored deploy/os-security-scan.json; summary counts and runtime versions are recorded in release-state.json. The scanner must be installed from its official release with archive SHA-256 verification. Preserve the established release gates.

## Hardened administration

Member login remains persistent; administrator access additionally requires a session-bound elevation lasting exactly 12 hours. Fresh password/Google login grants elevation; existing sessions reverify at /admin/dogrula. Identity changes revoke elevation through migration 0012 triggers. Protected APIs return private JSON 401 without redirecting editors. Legacy administrator sessions already expire after 12 hours. A rollback to the pre-elevation image restores its older administration policy, despite database compatibility.

Production and candidate runtimes use read-only root, /tmp tmpfs (64 MB, noexec/nosuid), no capabilities, no-new-privileges and 128 PIDs. Persistent writes stay in /data. CSP initially uses Report-Only; reports retain bounded directive counts only, never URLs or samples. Permissions-Policy disables camera, microphone and geolocation.

Install reviewed Nginx controls with sudo python3 /opt/arenaturka-astro/deploy/install-host-security.py. It applies authentication-only 30 requests/minute/IP with burst 10, 429 rejection and one-day HSTS. After HTTPS/redirect checks, repeat with --hsts-max-age 31536000. No preload or includeSubDomains. The optional --ssh disables root/password/keyboard-interactive login only after independent arenadeploy key, sudo, Git and offsite backup checks. The arenaturka SSH alias uses arenadeploy; canonical Git access uses sudo git-upload-pack/git-receive-pack. The administrative account has passwordless sudo, so protect its SSH key as a root credential.

Mac launchd runs scripts/offsite-backup.py from this Git repository; export and status acknowledgment use sudo over SSH. Its local destination remains unchanged; retain only the latest two verified Mac recovery archives. The root-owned /usr/local/sbin/arenaturka-astro-export is installed from deploy/astro-export.py and streams private recovery files only to the protected Mac archive. Do not keep site backups on the server.

Refresh running-image evidence without deployment with sudo python3 /opt/arenaturka-astro/deploy/security-audit.py. It shares the deployment lock, verifies immutable image identity and refreshes the private 24-hour audit cache. A failed audit marks its cache unverified; new findings are displayed without triggering an automatic update or publication. Cloudflare real-IP ranges are versioned in deploy/cloudflare-realip.conf, verified against the official API; install-host-security.py installs them atomically with Nginx controls.

After report-only browser/provider validation, enable the exact running-image policy at the proxy with sudo python3 /opt/arenaturka-astro/deploy/install-host-security.py --hsts-max-age 31536000 --enforce-csp (add --ssh when preserving key-only SSH). Nginx hides the Report-Only header and emits Content-Security-Policy; private /api/security-status exposes aggregate directive counts only. Subsequent applications preserve existing HSTS/CSP policy unless explicitly changed; --report-only is the explicit rollback to observation mode.

Administrative database admission rechecks the original session and 12-hour elevation before every queued write and lock retry. Expiry/revocation during uploads, password work or SQLite waiting returns private JSON 401; no background work or partial transaction is accepted. Deferred redacted error logging explicitly uses its independent admission queue. The account menu retains the management link for administrators whose elevation needs renewal. Candidate HTTP gates exercise expiry while a real external SQLite writer lock is held, then require recovery and no enqueued job.

The full test suite runs files serially so bounded password deadlines remain meaningful when other local workloads consume CPU. No test, assertion or production timeout is skipped or relaxed.

## Public contact form

`/iletisim` renders existing CMS contact sections on the left and a narrower contact form on the right. Small screens show the form first in one column. The message counter updates locally from the native textarea value and the unchanged 5,000-character limit remains enforced on the server. Topic, name, reply address and plain-text message enter a separate encrypted `contact_mail_outbox` atomically with abuse counters. The recipient is fixed to arenaturka@gmail.com; visitors cannot choose a recipient, sender, subject, attachment or HTML. The existing mail worker sends through the configured TLS-required SMTP transport, using the visitor address only as Reply-To. SMTP acceptance does not guarantee inbox placement.

Keep the existing stable MEMBER_MAIL_QUEUE_KEY. Form tokens are signed, browser-cookie bound, valid for one hour and accepted after three seconds. Same-origin checks, a honeypot, streamed 64-KiB request cap, strict field/header validation, idempotency and per-IP/per-address/global limits apply. Nginx must continue overwriting X-Real-IP with its trusted real-IP result. Contact pages are private/no-store and excluded from Analytics. Cookies arena_contact (one hour) and arena_contact_notice (five minutes) are HttpOnly/Secure/SameSite=Lax and limited to /iletisim.

Contact capacity is independent of member mail (50 outstanding contact messages). Encrypted payloads expire after seven days and are erased after successful SMTP acceptance or expiry; safe metadata is bounded to 30 days/latest 500 finished records. Five automatic retries use renewable owner leases; administrator retries require existing authentication/elevation and CSRF, retain the original expiry and are visible at /admin/bakim#iletisim-epostalari. Crash after SMTP acceptance can cause a duplicate with the same Message-ID. SMTP credentials remain confined to the mail worker. Image rollback preserves the queue but pauses contact delivery until a supporting image runs.

The canonical release requires contact-form-security-and-delivery: isolated abuse/capacity/rollback/crash/retry tests plus the freshly built server's actual HTTP form, preserved validation input, encrypted enqueue, success redirect and synthetic worker delivery. No release test sends mail to production recipients or injects faults into live data.

## İş birlikleri

`/is-birligi` and `/admin/is-birlikleri` implement free applications, immutable/versioned private quotations, manual provider links/payment/refund confirmation, sponsored drafts and a single time-bound homepage card. Sales default closed until the administrator explicitly verifies merchant onboarding, service acceptance and billing. No card details are collected. Optional automatic iyzico checkout uses a private .iyzico.env and a separately supervised payment reconciliation worker; provider credentials never enter Git or the image. The exact callback proxy rule is installed with the existing host-security installer. Quotation acceptance and delivery are separate actions. See docs/PARTNERSHIPS.md. The existing release requires partnership-workflow-and-publication on a synthetic disposable database. Install reviewed token-path logging privacy with the existing host-security installer before sharing quotation links; preserve current HSTS/CSP choices.

## Encrypted Google Drive recovery

See docs/DRIVE_BACKUPS.md. Host backup/verification and hourly notification services are independent of the application image. Only the separate host notification action may read the existing SMTP credentials to alert hsynemanet@gmail.com; never pass them to Restic/Rclone or application web/content processes. Keep SERVER_BACKUPS=off and the independent two-copy Mac recovery policy.

Host CPU history: `deploy/astro-status.py` samples `/proc/stat` every minute and keeps 24 hours of one-minute averages in `data/.cpu-history.json` (root-only, never committed). The timer runs the installed copy `/usr/local/sbin/arenaturka-astro-status`, which `release.py` does not update; after a release that changes `deploy/astro-status.py`, copy it from the clean production checkout (`install -m 700`) and run `systemctl start arenaturka-astro-status.service`. CPU is informational on /admin/teknik and does not change overall health.

Public game/catalog/calendar projections use separate SQL-triggered revisions
(`game_projection_revision`, migration 0034), not the broad HTML generation.
Scheduler timestamps and unrelated settings must not rebuild the entire catalog
on a web request. Relevant edits from any connection, including the previous
runtime image, invalidate immediately. Cache fills use one read snapshot and
never publish transaction-local data. Each domain retains at most 32 entries
and a 100,000-row aggregate budget (a single larger projection is retained alone).
Revisions are checked on every read; unchanged data does not expire on a timer
and force a catalog-sized refill in the HTTP process. Member filtering remains outside public data
projections; ICS enrichment selects only the requested releases. See
docs/verification/downtime-2026-12-17.md for CPU sampling and reproduction evidence.
Migration 0035 narrows Steam price-record invalidation to the `free` field;
retry timestamps, fetch errors and paid amounts do not affect calendar rows.
Free-state changes, record deletion and key reassignment still invalidate.

If an ongoing catalog CPU incident prevents the existing release preflight,
`sudo python3 deploy/catalog-load-guard.py --enable` temporarily admits only one
concurrent anonymous `/oyun/` or `/oyun-cikis-takvimi` request at Nginx. Excess
requests receive 429; member/admin-cookie requests and other paths are exempt.
This is load containment, not authentication or a release-gate exception. It
validates configuration and reloads without restarting. Remove it with `--disable`
after the corrected runtime is healthy, then verify unguarded public traffic.

The runtime stage upgrades libpam, libzstd1, zlib1g, glibc (libc6/libc-bin) and util-linux packages with apt (official Node base, unchanged FROM) because the base had not yet rebuilt with those Debian security fixes and the OS scan gate blocks fixable high issues. Remove packages from that RUN line once the pinned base already carries them.

## Member roles

Members retain their existing accounts. `member`, `writer`, `editor`, and `admin`
are the only assignable roles; groups/ranks grant no access. Existing member and
legacy administrators retain access. Writers can edit only their own drafts and
submit them for review; editors manage content, media and comments, but cannot
manage members, privileges, technical settings or integrations. Unknown staff
routes/actions default to denied. Every queued mutation rechecks the original
session, elevation and role. Draft previews also enforce writer ownership.

Roles are edited under Üyeler → Düzenle → Hesap ve giriş bilgileri. A role change
requires verification within ten minutes, captured identity version and CSRF.
The existing identity audit records actor/time/changed field names. Role changes
invalidate elevated access immediately; normal member sessions remain intact.
Migration 0028 preserves existing roles and adds last-active-admin update/delete
triggers plus draft review requests. Editing a draft clears its review request
unless the writer resubmits it. No new role can publish without editor/admin
permission. The release gate `member-role-boundaries` exercises real HTTP against
synthetic isolated data and verifies both existing admin login paths. Image
rollback retains roles/review data; the previous image only admits administrators.

### Founder-only content removal

Content deletion, trash and post archiving require the elevated member administrator
with immutable member ID 1 (Big Boss). Neither a Kurucu/Moderatör group label, a
matching display/login name, another administrator nor a legacy administrator
session grants removal permission. Other staff retain editing/publication and
comment moderation; editing or unpublishing is distinct from record deletion.
Single/bulk comment trash aliases are checked on the server. Transfers and
transfer-job retries are founder-only to prevent indirect content replacement.
Other administrators cannot edit the founder's identity or delete that account.
The member list groups only role=admin under Yöneticiler, displays actual role in
Yetki, and labels the independent group/rank explicitly. Existing roles and groups
are not migrated or changed. The role HTTP gate exercises founder success and
writer/editor/other-admin/legacy denials, rank spoofing and identity takeover.
Image rollback to an older version restores that version's broader deletion policy.

## Game matching resource isolation (schema 36)

Within the dedicated 544 MiB container the background worker uses a 384 MiB
V8 old-generation limit and requests Linux nice 8. These are process controls,
not an RSS reservation. Game scheduling backs off from 25 to 150 or 500 ms
under cgroup working-set pressure, memory stalls or high worker RSS. Other jobs
can still run. Inspect memory.events deltas, memory.swap.current, pressure,
process RSS, queue heartbeat and completed catalog epochs together.

A new game's normalized names are journaled in its writer transaction. The
worker still checks the archive in bounded pages but only requeues possible
matches. Missing epochs, edits, old writers and large changes use full matching.
The matching index holds only detector fields. Keep the previous-image gate.
Anonymous SSR cache misses share per-process token buckets (8/s with four
in flight for game pages, 5/s with two in flight for advisor requests).
Review 429s alongside upstream latency before changing those budgets.

## Independent workers and staged deployment

Use release.py for transitions. Legacy layout definitions remain for compatibility tests.
Blue-green requires the payment layout with four independent workers. Web and green bind
127.0.0.1 ports 14321 and 14322 respectively. The active upstream file controls both the
site and payment callback. The installed status collector reads it as well. Keep the versioned
Nginx site and callback aligned with the host. Unexpected routing edits block automatic adoption.
Never scale the services or start an extra worker manually. Compose must run through compose_command
to select the web credential filters and appropriate secret for the layout. The web supervisor reads
the old OpenAI mount only in combined layouts. The final web container mounts runtime metadata instead.
Keep deploy/web-game.env and deploy/web-mail.env after the private env files in Compose order.
Each filter computes the feature availability before clearing credentials. Keep the stable queue key.
Only background mounts the OpenAI key in the final layout. Payment also needs the queue key.

Legacy combined and SEO-only budgets remain 1536 MiB. New stages total 1792 MiB. Web steps down
from 1088 to 896 to 768 MiB. SEO uses 160, background 544, mail 192 and payment 128 MiB.
Isolated tests exercise all new layouts with disposable data and no external worker network.
Each worker must survive a restart without web interruption. Verify the maintenance queue afterwards.
Check both Docker health and the installed technical status collector. Monitor OOM and restart counts,
site latency and durable job progress after each transition. No 24-hour delay is required.

## Blue-green release and rollback

The release lock covers the entire switch. Existing upgrade, previous-image, job and security
checks run first. A disposable database tests simultaneous web versions with one login session.
Each web slot has private password health in tmpfs. Only the inactive web is started, with 768 MiB
of additional capacity during overlap. Keep schema changes backward-compatible and short. Plan a
separate migration for work that can block live writers. Workers stop before replacement to keep
each queue single-owner. A brief delay in background work is possible during the change.

Nginx serves the two verified generations of public Astro JS and CSS under /var/lib/arenaturka-assets.
The release stages only public bundles from the running containers. It rejects conflicting names.
It tests Nginx config, reloads gracefully, waits for old workers and probes the selected upstream
over loopback TLS before retiring the previous web slot. The origin header is loopback only.
Release state records the slot pair, probes and 502 count. Verify public HTTP separately.

If verification fails, the previous web is kept online. The old route is reloaded before the
new web is removed. Workers return to their previous immutable image. No database restore occurs.
If route confirmation fails, preserve both containers. Under the deployment lock compare the
upstream file, the loopback X-Arena-Origin header, container image IDs, runtime.env and release
state before recovery. Never blindly remove a standby or force a second concurrent release.

The isolated catalog gate uses the web memory limit and an offline disposable database.
It compares advisor covers to catalog order and exercises month, catalog, recommendation
and filtered-calendar queries in one process. CATALOG records are MiB and elapsed milliseconds.

## Runtime audit schedule

After a verified release, install the reviewed deploy/arenaturka-security-audit.{service,timer} files as root (0644) in /etc/systemd/system. Run systemctl daemon-reload, start the service once and verify data/security-audit.json against the active image before enabling the timer with --now. The timer runs at 04:25 and 16:25 UTC with up to ten minutes of jitter. A busy deployment lock skips that run. A scan failure invalidates the previous display. To retire the schedule disable the timer with --now before rolling back to a revision without the audit script.

The full Trivy record stays in deploy/os-security-scan.json. Only selected fields and isolated image component checks enter the admin report. Review source usage again when adding archive processing, command execution or filesystem permission handlers. New CVEs and changed package versions require review. No display classification exempts a package from the release gates.

SVGO 4.1.0 uses a scoped css-what 8.1.0 override on Node 26.15.1. Recheck it when upgrading SVGO. Remove it once upstream resolves a patched version itself and repeat the selector, SVG and npm audit checks.

The same scoped override pins css-select 7.0.0 (23 December 2026). SVGO 4.1.0 declares css-select 6, whose domutils 3.x carries high-severity advisories that block the npm release gate. SVGO supplies its own selector adapter. Remove the override once SVGO depends on a fixed css-select, then repeat the selector, SVG and npm audit checks.

Catalog timings exclude the explicit garbage collections around each step. Compare
row counts and step order before comparing runs. The advisor step builds its input,
rank scores both result sets, and search reuses the filtered calendar data when
available. Retained heap and process peak RSS are cumulative across steps. These
isolated observations are not HTTP latency percentiles.

For directory scaling run `node --expose-gc scripts/check-game-scale.mjs 50000`
and repeat in separate processes with 100000 and 500000. Only synthetic data
in a new temporary directory is used. Run on a development machine, never on
the live host. The measurements include first page, cached access, last page,
single profile and an edit. Process peak RSS includes the fixture setup.
These checks do not certify full-site capacity at those sizes.

The isolated release catalog gate compares first, middle and last directory
cards with the legacy order and checks card detail limits. CATALOG warm uses
twenty serial calls after initial loading. Compare only similar data sizes
and hosts. Use separate HTTP load tests for user-facing latency and saturation.

## Game reads

Each production web slot starts one scripts/game-reader.mjs child through the
server middleware. The process has a read-only connection, no service credentials
and a 192 MiB old-space cap within the existing web container. Only eight requests
including the active one are admitted. Reads expire after 12 seconds. A stalled
active computation terminates the reader. The next request after process exit
starts a fresh child. There is no synchronous web fallback. The existing public
game rate limits remain in place. Validate response parity, a distinct process,
cancellation and recovery on disposable data only.

### Oyun dizini (şema 37)

Arka plan çalışanı oyun adreslerini 256 kayıtlık gruplarda hazırlar. İlerlemeyi salt okunur olarak `SELECT next_id, (SELECT count(*) FROM game_directory) FROM game_directory_work` ile izleyin. NULL tamamlanmış dizini gösterir. Oyun adı veya kimliği değişince SQLite tetikleyicileri etkilenen ilk kayıttan itibaren yeniden hesaplamayı başlatır. Kesintide işlem son kayıtlı noktadan sürer. Önceki uygulama imajına dönerken tabloları ve tetikleyicileri koruyun.

### Haber ve oyun isteklerini birlikte ölçmek

Üretim derlemesinden sonra güncel şemada, dizini hazır, yayımlanmış bir yazı ve oyunlar içeren çevrimdışı kopyayla `node scripts/benchmark-game-contention.mjs KOPYA.sqlite 150` çalıştırın. Test geçici bir veritabanı ve yerel HTTP sunucusu kullanır. İlk beş tur ısınmadır. Kontrol ve karma gruplar aynı aralıkta, dönüşümlü sırayla ölçülür. Karma grupta liste, takvim araması ve iki öneri çağrısı haberle birlikte gönderilir. HTTP hataları testi durdurur. Haber p95 artış hedefi en fazla %10. Oyun uçlarının p95 değerlerini de önceki sürümle karşılaştırın.

### Dizin boyutu (şema 38)

Tamamlanan dizinde `SELECT total FROM game_directory_size` gerçek oyun sayısına eşit olmalıdır. Hazırlık sırasında önceki toplam okunmaz. Yayımlama tetikleyicisi sayımı son grupta yeniler. Önceki imajın arka plan çalışanı da aynı tetikleyiciyi çalıştırır. Önceki imaja dönüşte tabloyu koruyun.

Ölçek kontrolü için `node --expose-gc scripts/check-game-scale.mjs 500000 --samples` komutunu 50000, 100000 ve 500000 değerleriyle ayrı süreçlerde çalıştırın. Her boyutta 100 yeni bağlantı açılır. İşletim sistemi önbelleği korunur. Süreler yalnızca katalog ve profil verisi okumasını ölçer.
