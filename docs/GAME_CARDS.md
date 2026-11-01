# Automatic game cards

Game cards use the existing SQLite database, numbered migration registry, background worker, database admission and public design tokens. No dependency, server, AI provider or public API was added. `game_cards_visible` defaults to `0`. A source push does not enable cards or deploy the application.

## Data and decisions

`games` stores provider identity and the last successful metadata. `game_aliases` records `igdb` and `local_verified` sources separately; a refresh only replaces IGDB aliases. Local aliases record their administrator and verification time. Normalized aliases may belong to multiple games: collisions are ambiguous, not silently reassigned.

`game_match_state` is a coalescing work ledger per article, including generation, processed content version, detector version, manual control version and current decision. Triggers mark inserts, edits and tag changes in the content transaction. HTTP saves neither contact IGDB nor depend on background queue capacity. `post_games` is the single primary assignment. Public reads hide stale automatic assignments; manual/hidden choices survive edits. Changes to a catalog or detector initiate a bounded rescan even if the article version has not changed.

`game_candidates` deduplicates discovery queries, and `game_candidate_posts` records articles to reconsider on resolution. Genuine no-result responses retry after 7, 30, then 90 days. Transport failures have a separate failure counter and bounded backoff; they do not consume the no-result schedule. New article evidence or an explicit administrator retry can advance the next attempt. Authentication errors pause provider calls.

The detection provider contract is `version` plus `detect(article, aliases)`. It returns candidate evidence (`gameId`, alias, title/intro/body support, category/tag support, collision and eligibility), discovery queries and comparison ambiguity. `validateDetection` is the only acceptance layer. A future AI provider must implement this contract and still use canonical verified game IDs and the shared decision layer. It must not generate metadata or write assignments itself.

Rules normalize Unicode, punctuation and Turkish apostrophe suffixes, use whole-name boundaries and require evidence of the primary subject. Short/common names need additional support. Comparison/list headlines and unrecognized edition/sequel suffixes abstain. Multiple titles, aliases with multiple owners and insufficient evidence also abstain. Body parsing excludes quotes, captions, scripts, navigation and embedded widgets. This conservative v1 deliberately misses some valid matches.

## Worker and provider

`game-cycle` uses the existing `maintenance` queue kind, owner leases and atomic commits. Each job completes after one bounded phase: up to 20 content analyses, catalog invalidation, one provider request, or 20 backfill registrations. New and changed articles take priority; each complete job returns its place in the FIFO queue to ordinary maintenance/media work. Content version, generation, control version, catalog epoch and lease are rechecked before accepting analysis. A failed cycle is visible in Site Health and must be retried there. Only the latest 100 successful game-cycle records are retained (older records are removed in bounded batches).

IGDB credentials are `IGDB_CLIENT_ID` and `IGDB_CLIENT_SECRET`. The production supervisor routes these only to the content worker, excluding web, reporting and mail children. They must be supplied privately at runtime, never committed. No credentials were installed by this change.

OAuth acquisition occupies its own worker cycle. A persisted one-second API reservation and one running-job lease enforce at most one concurrent request. Each request has a four-second timeout; no network operation happens in a SQLite write transaction. Used game metadata refreshes weekly; failures preserve prior data. Request/error/429/scheduled-retry counts retain 30 UTC days, include OAuth calls and represent local usage, not a provider quota.

The integration uses `game_type`, `age_ratings.organization` and `age_ratings.rating_category`; it does not depend on their deprecated predecessors. API field documentation checked 2026-11-01: https://api-docs.igdb.com/ . Before production, configure access and confirm the commercial partnership/attribution requirements. No commercial account or partnership was created.

## Management and presentation

Site Health links to `/admin/oyun-kartlari`; each saved article editor links to its assignment and displays the current status/reason. Administrators can pin a game, hide the card, return to automatic matching, add verified aliases, inspect counters, retry discovery and independently control visibility. Forms use CSRF, same-origin middleware, captured versions and shared database admission with post-wait administrator reauthorization.

The catalog select currently displays at most 1,000 games. The status list shows 30 recent articles; a known article can always be opened by ID. A searchable/paginated catalog is a future improvement if that scale is reached.

`ArticleGameCard.astro` reads local state only and renders before article tags. It uses existing font/color/radius tokens, 112px desktop and 80px mobile covers, fixed image dimensions and lazy loading. Missing metadata is omitted; missing covers have a neutral placeholder. Provider genres/platform names remain source labels; no automatic translation or inferred age rating is performed. Images use the IGDB image host, while metadata is served locally. The public card adds no hydration. No game hubs or bookmark feature were added.

## Verification and safe local reproduction

- `npm run verify:release` runs full tests, typecheck and production build with disposable DATA_DIR.
- `python3 -m unittest discover -s deploy -p 'test_*.py'` runs deployment tests without deploying.
- `node scripts/check-game-cards-corpus.mjs READ_ONLY_DATABASE [REPORT_JSON]` evaluates the 100 labeled public articles against an explicit fixture catalog. It opens the source read-only. Article hashes detect corpus drift; labels are subject judgments, not fact-checks of article claims. This is an in-sample calibration result, not an independent holdout or live IGDB accuracy guarantee.
- `scripts/check-game-cards-runtime.mjs` requires a disposable directory under the OS temp directory named `arena-game-preview-*`, an existing current-schema test database containing public articles, and a `.game-cards-test` ownership marker. It seeds local fixture posts/admin sessions, starts a built HTTP server and background worker on loopback, checks authentication/CSRF/origin/version/visibility and samples reads/editor writes. It stops its children on exit. Never point it at a real data directory.
- Previous-reader validation covers schema v20 reading and writing the upgraded v21 SQLite copy. The actual previous production container gate remains required before any separately authorized release.

See `docs/verification/game-cards-2026-11-01.md` for measured results and limitations. Production deployment is explicitly outside this delivery.
