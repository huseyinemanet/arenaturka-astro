# Web database lock admission

Canonical source is Git main at `https://github.com/huseyinemanet/arenaturka-astro.git`. Reconcile concurrent edits, pass local full release/Python tests, commit and push, fast-forward a clean server checkout, then use only `python3 /opt/arenaturka-astro/deploy/release.py`. Pushing is not deployment. Preserve persistent data, private environment files and current/previous verified immutable images.

## Lock policy

The shared runtime SQLite connection uses WAL, foreign keys and `busy_timeout=0`. HTTP must never sleep inside a native SQLite lock wait. Startup migrations retain their separate locked/transactional 30-second startup policy; content/mail workers retain their independent 100-ms policy. No schema change or password/hash conversion is required.

`database-admission.mjs` is the one web write admission queue: at most 32 total pending operations (one active retry and 31 waiting), 1,000 ms per operation including queue/backoff, at most 12 attempts with capped asynchronous backoff. Queue overflow/unavailable/exhaustion/deadline returns generic 503 + Retry-After: 1. Request.signal cancels queued work or active backoff immediately; cancelled work must never execute after recovery. The deadline is also bounded by an explicitly supplied credential-flow deadline. Backoff leaves HTTP readers and timers free to run. Each synchronous attempt runs to completion; this is not an interrupt mechanism for long queries or filesystem I/O.

Use `retryDatabaseWrite` only around a synchronous atomic helper which owns and fully rolls back its transaction, or `writeDatabase` for callbacks that need an enclosing BEGIN IMMEDIATE / COMMIT / ROLLBACK. A returned error result rolls back that enclosing transaction. Never await in an open transaction. Async callbacks are rejected. Never replay an HTTP handler, network request, password calculation, file upload or a sequence which already committed a side effect. Capture tokens/versions from the original submitted form; recheck current session, credentials, identity, capability and content/media versions inside each acquired transaction. Do not silently refresh stale submissions.

Web entrypoints cover administrator/member login, registration/recovery/verification, account profile/password/session/capability changes, Google flow writes, comments, poll votes, management actions, native settings POST, maintenance enqueue and job retries. Computation and network/file operations stay outside write retries. Native account/settings forms retain their existing submitted values on errors. Existing synchronous helpers remain usable by isolated tests and workers; HTTP callers must await admission at atomic boundaries.

## Error logging

`recordError` captures only bounded redacted primitives and returns the correlation ID immediately. A separate RAM-only queue admits at most 128 total records, 1,000 ms including queue/backoff, at most 12 attempts. Its synchronous attempts use BEGIN IMMEDIATE with no native lock wait and atomically insert plus existing retention (30 days / latest 5,000 records). It does not hold Request, cookies, locals, bodies or credential values. It does not inherit request cancellation, so a disconnected request may still leave a safe diagnostic.

Automatic HTTP 404 responses are counted in RAM (`ignoredNotFound`) and automatic HTTP 429 responses in RAM (`ignoredRateLimited`) without entering the diagnostic write queue; proxy access logs retain their HTTP status. Explicit `recordError` calls and all other HTTP errors still persist normally. This prevents missing-page/bot traffic, already excluded from the admin error list, from competing with actionable diagnostics; bot probing of rate-limited routes (for example Google sign-in) no longer exhausts the 5,000-record retention window.

Diagnostics are best effort: overflow, timeout, permanent write errors or web process exit can lose pending records. No unbounded retry, persistent secret payload, recursive logging or request-level await is allowed. Redacted counts expose accepted/completed/rejected/timed-out/cancelled/failed/retries and peak pending; Site Health warns on lost diagnostic records. `flushErrorLogs` exists for deterministic isolated tests, never HTTP responses. Reading the error list does not perform retention writes. Database contention responses avoid recursively queueing another database failure diagnostic.

## Verification and rollback

Admin-only private/no-store `/api/database-capacity` reports live web busy timeout, write/error queue bounds and counters, never SQL, identities, payloads or submitted values. Site Health reports write capacity and diagnostic losses. The health summary separates capacity rejection, timeout and permanent write failures. The API also reports the last loss timestamp, a fixed reason and numeric SQLite primary code only, never exception text or SQL. Counters reset with the web process.

Mandatory `database-contention-and-recovery` runs in the disposable candidate container. It requires live web busy_timeout=0, private authenticated status, an external SQLite writer lock, responsive unrelated GET and 404/error responses, short-lock successful versioned mutation exactly once, stale-version rejection after waiting, sustained-lock saturation/deadline with no partial writes, real socket cancellation and recovery after lock release. Pure Node candidate tests also cover queue bounds, backoff responsiveness, full rollback before retry, no late writes and bounded diagnostic loss/recovery. Fault injection refuses live container names. Startup readiness must pass the complete web/content/mail/password health check within bounded retries, including the previous image; an HTTP response alone is insufficient. Full tests, typecheck, production build, schema/data preservation and real previous-image compatibility remain mandatory before switching.

Rollback changes only the image and retains current data. The previous image reads the unchanged schema and records but retains its old synchronous lock-wait policy. No production fault injection or server backups are created by these tests.

Release capacity unit tests run sequentially in disposable candidate-image containers before the full isolated web/worker runtime starts. They use synthetic temporary data with no live data mount or network. Deadlines and assertions are unchanged; the real HTTP capacity, process isolation and contention/recovery gates still run on the complete candidate runtime.

The authenticated capacity response includes writes.timing with the last 512
completed, timed out, cancelled or failed admitted operations in this process.
waitMs measures elapsed time outside synchronous attempts, including queue,
backoff and scheduling delays. attemptMs sums authorization and callback time
across attempts. Neither metric directly measures SQLite lock ownership.
Reports contain sample count and p50, p95 and max in ms only, with no labels,
statements, input values or account identifiers. Restart resets the samples.
