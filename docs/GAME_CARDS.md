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

IGDB credentials are `IGDB_CLIENT_ID` and `IGDB_CLIENT_SECRET`. The production supervisor routes these only to the content worker, excluding web, reporting and mail children. They must be supplied privately at runtime, never committed. Compose loads the optional private `.igdb.env` file. It is excluded from Git and build inputs; only the content worker inherits its IGDB variables.

OAuth acquisition occupies its own worker cycle. A persisted one-second API reservation and one running-job lease enforce at most one concurrent request. Each request has a four-second timeout; no network operation happens in a SQLite write transaction. Used game metadata refreshes weekly; failures preserve prior data. Request/error/429/scheduled-retry counts retain 30 UTC days, include OAuth calls and represent local usage, not a provider quota.

The integration uses `game_type`, `age_ratings.organization` and `age_ratings.rating_category`; it does not depend on their deprecated predecessors. API field documentation checked 2026-11-01: https://api-docs.igdb.com/ . Before production, configure access and confirm the commercial partnership/attribution requirements. No commercial account or partnership was created.

## Management and presentation

Site Health links to `/admin/oyunlar?sekme=eslesmeler`; each saved article editor links to its assignment and displays the current status/reason. Administrators can pin a game, hide the card, return to automatic matching, add verified aliases, inspect counters, retry discovery and independently control visibility. Forms use CSRF, same-origin middleware, captured versions and shared database admission with post-wait administrator reauthorization.

The catalog select currently displays at most 1,000 games. The status list shows 30 recent articles; a known article can always be opened by ID. A searchable/paginated catalog is a future improvement if that scale is reached.

`ArticleGameCard.astro` reads local state only and renders before article tags. It uses existing font/color/radius tokens, 96px desktop and 72px mobile covers, fixed image dimensions and lazy loading. Missing metadata is omitted; missing covers have a neutral placeholder. Controlled genre vocabulary is translated into Turkish at render time; recognized platform abbreviations are expanded and proper names are retained. Unknown genre labels are omitted pending a verified translation. PEGI and ESRB ratings are preferred when available; otherwise provider ratings are shown without inferred ages. The shared secondary button links to IGDB with `nofollow external noopener noreferrer`. Images use the IGDB image host, while metadata is served locally. The public card adds no hydration. No game hubs or bookmark feature were added.

## Verification and safe local reproduction

- `npm run verify:release` runs full tests, typecheck and production build with disposable DATA_DIR.
- `python3 -m unittest discover -s deploy -p 'test_*.py'` runs deployment tests without deploying.
- `node scripts/check-game-cards-corpus.mjs READ_ONLY_DATABASE [REPORT_JSON]` evaluates the 100 labeled public articles against an explicit fixture catalog. It opens the source read-only. Article hashes detect corpus drift; labels are subject judgments, not fact-checks of article claims. This is an in-sample calibration result, not an independent holdout or live IGDB accuracy guarantee.
- `scripts/check-game-cards-runtime.mjs` requires a disposable directory under the OS temp directory named `arena-game-preview-*`, an existing current-schema test database containing public articles, and a `.game-cards-test` ownership marker. It seeds local fixture posts/admin sessions, starts a built HTTP server and background worker on loopback, checks authentication/CSRF/origin/version/visibility and samples reads/editor writes. It stops its children on exit. Never point it at a real data directory.
- Previous-reader validation covers schema v20 reading and writing the upgraded v21 SQLite copy. The actual previous production container gate remains required before any separately authorized release.

See `docs/verification/game-cards-2026-11-01.md` for measured results and limitations. Production deployment is explicitly outside this delivery.

## Rules 2: context before discovery admission

An exact IGDB result is only a candidate. New catalog entries now require at least one linked automatic article to pass the same conservative primary-game validation used for cards. Admission checks the latest 20 linked automatic articles, outside a write transaction; the lease commit rechecks content version, generation, manual-control version and candidate linkage. If all supporting articles changed, no stale catalog entry is accepted. The bound can miss evidence present only in older linked articles; it deliberately favors safety and bounded worker time.

Automatic cards require a name at the start of the title, that name in the lead, and unambiguous category/tag support for the same game identity. Canonical names and alternative names share category/tag support. Software, hardware, film and television categories veto automatic acceptance. Collection/compound-topic markers also abstain. Missing support is a deliberate no-card decision, even for a real game. A generic category without a verified matching tag is insufficient; this reduces coverage. Explicit manual decisions remain unchanged.

A provider result rejected for context uses the existing candidate retry state with `error=context-unverified`; it is not an API error or proof the game is absent. No schema change is needed. Existing catalogs are not purged; stricter rules also apply when those records are matched. The detector version is `rules-2`, invoking the existing catalog invalidation/rescan mechanism. No runtime flag is enabled by this change.

## Rules 3: identity guards and coalesced discovery

Rules 3 supersedes the Rules 2 candidate-state description above. `not_found` means no exact name/alias result (7/30/90-day retries), `ambiguous` means unresolved provider identities (30 days), and `context_rejected` means insufficient article evidence (90 days). API failures retain their separate backoff. A changed article version or new linked article can wake a candidate; an explicit admin retry includes all three rejection states. The admin list shows bounded per-candidate reasons and retry times. Previously stored states are preserved by the additive migration and reclassified on their next discovery attempt.

IGDB's current `game_type` and expanded `parent_game` relations distinguish direct main-game/DLC/update families. Child records cannot acquire the parent's broad aliases as their own identity. Explicit child titles can inherit context from a verified parent; unrelated, missing or conflicting relationships still abstain. The same detector is used for provider validation and catalog matching. Metadata relationship changes invalidate decisions, while visual-only refreshes do not.

Compact numbered hashtags support a full title already present in the title and lead, provided compressed ownership is unique. Dates and update-version numbers are separated from actual sequels. Unknown proper-name title extensions, qualified remasters, explicit DLC/expansion leads and multiple editions fail closed. This can reject legitimate headlines mentioning another proper noun (for example anti-cheat software); no manual whitelist or sample-specific game exception was added.

Migration 0022 adds a 30-second trailing catalog debounce, capped at 120 seconds. A running bounded archive pass snapshots its epoch and upper article ID, preserving its cursor across subsequent changes. A later epoch gets another pass, so earlier articles are not forgotten. New/edited articles still take priority. Identical alias additions do not restart the scan, and orphan candidates cannot keep scheduling empty jobs.

`node --env-file=PRIVATE_ENV scripts/check-game-discovery-sample.mjs CORPUS_JSON REPORT_JSON [BASELINE_GAME_MODULES]` runs the production worker against an empty disposable catalog with cards off. Input shape: `{articles:[{id,title,content,excerpt,category_id,category,tags}], labels:{articleId:expectedNameOrNull}}`. Labels are used only for reporting, never passed to detection. The source corpus and engine hash, actual requests, game IDs, rejection reasons and cleanup are recorded. Keep public article snapshots outside Git and keep credentials private. Review game IDs manually before scoring names with canonical/alias differences.

See [rules-3 verification](verification/game-discovery-rules3.md). Local v21-to-v22 reader/writer compatibility is tested; the real previous-container gate remains mandatory before any separately authorized production release.

## Rules-4 identity evidence and bounded exact search

Rules-4 retains the shared detector/validator and existing worker scheduling. Provider remake, remaster, expansion and DLC names are stored as related identities. An explicit related identity in the lead prevents a shorter original-game card even if the related game is absent from the local catalog. Unknown colon-qualified lead names also abstain. Relationship metadata changes invalidate prior decisions. Existing cached metadata receives these fields on its normal refresh; a future release should verify a refreshed warm catalog before enabling cards.

Title, lead and explicit category/tag support may come from different verified aliases of the same ID. Collision and edition blocks survive that union. Compact hashtags resolve only to a uniquely owned multi-word alias: existing numeric aliases remain supported, while nonnumeric compact forms require at least eight characters. Common-word hashtag protections remain in place. A longer verified name belonging to the same ID does not count as an unknown sequel.

Migration 23 adds `game_candidates.exact_search`. If a normal search has no exact canonical/alias result, one exact name/alternative-name filter runs in a subsequent worker cycle, using the existing persistent API gate and lease. It never adds a second network request inside a cycle. Provider errors preserve the phase; a completed attempt resets it and retains the existing status-specific retry schedule. Namesake ambiguity and article context are still checked after exact filtering.

`check-game-discovery-independent.mjs` supports explicit measurement-only `exactFallback: false` and `replayFile` corpus options. Replay files map `JSON.stringify([query, exactBoolean])` to captured provider response rows. Replay uses a virtual clock, makes no HTTP requests and reports missing response keys; the summarizer refuses incomplete replay. Simulated request counts must never be presented as actual API usage. Neither option affects production behavior.

See [rules-4 verification](verification/game-rules4.md) and the pre-registered cross-category labels. The previous independent100 is now development data; the new holdout was labelled before engine results. Production deployment and public visibility changes are outside this delivery.

The first cross-category holdout exposed an additional short-name collision: IGDB's separate `LOL` game was admitted for League of Legends articles. That holdout is now regression data, not a final independent pass. Canonical names of at most three characters require a longer verified alias in the title or lead; repeating the same acronym in prose and tags is insufficient. This deliberately abstains on short-title games lacking that independent identity evidence. It does not block short aliases of a verified long canonical name. A fresh holdout B excludes all earlier tested article IDs and freezes labels before execution.

## Rules-5 candidate extraction

Rules-5 changes discovery candidate generation rather than acceptance thresholds. Title prefixes corroborated by the lead, including punctuation-delimited names, precede generic tags. Query extraction preserves HTML line boundaries, splits CamelCase/numeric hashtags, and only uses tag queries supported in the title/lead. Four candidates remain the per-article limit. These are query hints, not verified aliases and never independently authorize a card.

A small normalized set of editorial operation phrases (cheats, how-to, system requirements, helicopter-use guide, sound/video settings) delimits a title without removing unknown subtitles or sequel numbers. The same operation boundary can remove a misleading conjunction from the comparison check. Related identities, short canonical names, conflicting aliases, manual decisions and provider identity checks remain intact.

The non-game early-pruning strategy exists only in `scripts/lib/game-discovery-experiments.mjs`; production workers do not import it. The measurement runner supports explicit recorded-response replay and a supplied training-derived warm seed. Cold and warm outcomes, seed provenance, simulated operations and actual HTTP usage must be reported separately. No AI, dependency, migration or worker scheduling change is introduced.

## Optional OpenAI candidate extraction

`game_ai_runtime` defaults off. GPT-6 Luna uses Responses structured output,
`store:false`, a 12-second deadline and at most 700 output tokens. Only published
unmatched/ambiguous automatic articles are eligible, newest first. No reader
request calls OpenAI. Private `.openai.env` is mounted as a read-only Compose secret and supplies `OPENAI_API_KEY` to the
content worker only; web, reporting and mail children do not receive it. The key is not in the container environment, including after image rollback. Create this private file before the first release using this Compose configuration.

The model supplies at most one name with verbatim title/lead evidence. Its
output cannot assign a provider ID, write a verified alias or publish a card.
Names must exist in both quoted input spans. Shared IGDB exact-identity,
relationship, collision, title, lead, subject and comparison guards still decide.
AI evidence can supply missing category/tag context for a unique exact verified
alias, but cannot override blocked film/hardware/software categories.

Migration 24 is additive and readable by previous runtimes. A durable run key
uses article ID, content version and extractor version. Fingerprints reuse an
unchanged input after administrative-only changes; catalog scans do not call
OpenAI again. Network calls happen outside transactions. Lease, version,
generation and manual control are rechecked before requesting and applying.

An atomic micro-dollar reservation precedes every request. Estimate uses the
UTF-8 request byte count plus 2048 token overhead and max output, at standard
$0.10 input/$0.50 output per million tokens (2026-11-02). Actual usage settles
successful responses, including rejected/malformed output. Uncertain requests
and lease loss retain the entire reservation and are NOT automatically retried,
preventing duplicate billing. Such rows are visible in administration; they need
operational investigation, not a blind retry. These are local estimates, not
provider invoice totals; taxes, price changes and unrelated API usage are outside
this ledger. No caching discount is assumed.

Administrator/CSRF/version-protected modes in `/admin/oyunlar?sekme=eslesmeler`:
- Off: no new paid work (existing cached evidence remains usable).
- Pilot: cumulative $1 plus monthly $5 caps.
- Monthly: pilot completed, monthly $5 cap only (UTC calendar month).

Visibility stays independent. Manual assignments and hidden cards remain locked.
The monthly mode is selected only after inspecting pilot correctness; enabling
it processes already-unmatched published archive entries gradually as well as
new articles. No additional queue, service or npm dependency is required.

Local regression pilot: `node --env-file=.env.local --env-file=PRIVATE_IGDB_ENV
scripts/check-game-ai-pilot.mjs PUBLIC_ARTICLE_SNAPSHOTS_JSON REPORT_JSON [ai|rules]`.
It requires the existing 100 labeled Rules-5 article IDs, uses a disposable DB,
starts with an empty catalog and never makes article writes to production.
Labels are scoring-only, never model input. This is a reused development sample,
not independent validation. The runner accelerates persisted due timestamps,
while real IGDB HTTP calls remain separated by at least 550 ms.

## Rich article cards (2026-11-03)

The weekly IGDB fetch also stores first release date, modes, themes, Turkish language support types, store URLs and separate player/critic scores with sample counts. Company roles combine when their sets match. Missing Turkish entries mean unverified information, never proof of no support. Prices, monetization, cross-play and current patch versions are not inferred. Store actions accept HTTPS product URLs on exact known store hosts; readers check current pricing and platform-specific language support there. Existing catalog rows acquire the extra fields on refresh.

The local content summary counts only published, non-hidden, currently valid automatic or manual primary assignments. It links the latest three matches (excluding the current article in presentation). It is a count of matched content, not the entire tag archive, and does not guess news/guide types from headlines. No network requests or hydration were added to article reads. Scores retain provider attribution and sample counts. No schema changes or new secrets are required.

## Game profile enrichment (translation and Steam price)

`/oyun/{slug}` shows IGDB media, release dates and facts. Two bounded worker phases enrich it, storing small JSON records in `settings` (no schema change):

- `game_tr:{id}`: Turkish translation of the IGDB description. **Off by default.** It runs only when `settings.game_translation_enabled='1'`, the game AI switch is on, `OPENAI_API_KEY` reaches the worker and the budget ledger allows it. With the switch off nothing is translated and stored translations are not rendered. Records are kept, so turning it on later shows them again. `UPDATE`/`INSERT` the setting to `'1'` to enable, delete it to disable.
- `game_price:{id}`: Steam TRY price, one request per worker cycle, refreshed daily per game with 3 second global spacing, failure backoff keeps the previous price. Only `store.steampowered.com/app/{id}` links are used.
