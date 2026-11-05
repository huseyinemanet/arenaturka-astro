# Phase 1 local work (incomplete)

No deployment, schema migration, HTML cache or edge configuration change.

Implemented initial bounded request telemetry (opt in with ARENA_PERFORMANCE=1),
including direct DatabaseSync prepare/get/all/run and exec calls, prepare duration,
SQL duration/count/max synchronous duration and busy errors. Timings do not store
SQL or bind parameters. HTML transformation and downstream SSR have separate timers.
Private existing database-capacity API exposes the bounded snapshot.

Route classes are coarse; detail and information pages currently share a class.
CPU is process CPU during the request interval, not request-exclusive CPU under
concurrency. RSS and event-loop histograms are process-wide; histogram starts at
process startup. SQL max duration measures synchronous event-loop occupation,
not a causal attribution of the entire process histogram to an individual query.

Request memoization currently covers settings only, invalidates on writes, and
ends with the request. Category SQL now uses separate filtered/unfiltered forms.
No index has been added. Ranking and pagination order are unchanged.

Outstanding: media alias lookup redesign and batching, minimal card projection,
category layout query removal with visual equivalence, isolated EXPLAIN/index
benchmarks, full cold/warm HTTP benchmarks and CPU/RSS/event-loop comparisons.
There is no measured performance-gain claim and this is NOT completed Phase 1.

Validation: npm run verify:release passed (608 tests, zero failures; typecheck zero errors; production build and canonical manifest check passed). Python deployment suite: 67 tests passed. Focused telemetry test passed after final instrumentation adjustment. HTTP performance benchmarks have not been run.
