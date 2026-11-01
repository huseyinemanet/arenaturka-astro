# Real IGDB verification, 2026-11-01

Local verification only. No deployment, application database writes, migrations, visibility enablement, runtime changes or new dependencies. Existing concurrent editor/automation changes were preserved.

## Connection and metadata

Created a separate confidential Twitch application, ArenaTurka Game Cards Local, with localhost redirect and Website Integration category. The existing Games Covers application was not rotated or edited. Credentials are in the user's private configuration directory, outside Git, mode 0600. Neither credentials nor access tokens are included in evidence. Credentials are loaded only into the explicit validation process; no persistent web/worker configuration was changed.

The initial successful smoke test returned HTTP 200 for token acquisition and GTA VI. The corpus run made 44 successful requests (one token and 43 game queries), zero API errors, zero 429s and zero retries, serially with at least 1.05 seconds between calls. Three additional cover requests returned 200, image/jpeg and valid JPEG signatures. Before credentials were corrected, an earlier setup attempt failed with 403; that is not included in the successful-run counters.

| Game | IGDB ID | Provider alias examples | Platforms returned | Rating examples |
| --- | --- | --- | --- | --- |
| Grand Theft Auto VI | 52189 | GTA 6, GTA VI, GTA6 | PS5, Series X\|S | PEGI 18, ESRB M |
| Red Dead Redemption 2 | 25076 | RDR2, RDR 2 | PS4, PC, XONE, Stadia | PEGI 18, ESRB M |
| Counter-Strike 2 | 242408 | CS2, Counter Strike 2 | PC, Linux | PEGI 18, ESRB M |

All three returned canonical names, covers, developers, genres, platforms and organization-labeled age ratings. The existing decoder successfully consumed game_type.type and age_ratings.organization/rating_category, without the deprecated category/rating fields. These are provider metadata observations, not independent certification of ratings or current platform availability. Stadia remains in historical platform metadata. Cover checks establish retrievability and image format, not a new visual/design review.

## Same 100 article IDs, real catalog

The existing detector and validation rules were unchanged. Queries used the fixture's subject labels and distractor names to prepare a real catalog, plus RDR2. Only the canonical names and alternative names returned by IGDB entered detection. No fixture alias or local_verified alias was injected. 34 unique records and 117 alternative names were accepted.

| Measure | Fixture replay | Real IGDB |
| --- | ---: | ---: |
| Total articles | 100 | 100 |
| Eligible for a primary-game card | 72 | 72 |
| Correct cards | 41 | 38 |
| False positives against existing labels | 0 | 0 |
| Precision among shown cards | 100% | 100% |
| Correct coverage among eligible articles | 56.9% | 52.8% |
| Shown fraction of entire sample | 41% | 38% |
| Eligible articles without a correct card | 31 | 34 |

Real decisions: 38 matched, 50 ambiguous, 12 unmatched. Of 62 abstentions, 34 are eligible and 28 have no single eligible game label. Seven eligible misses lack an accepted catalog record; the other 27 have a catalog record but fail conservative subject/alias rules.

Catalog misses affecting eligible articles:
- Mad Max (1 article), Prince of Persia: The Lost Crown (1): multiple exact-name records, rejected rather than arbitrarily selecting a platform/edition.
- Overwatch 2 (3), Pokémon Winds and Waves (1), Blox Fruits (1): no exact canonical/alternative name in the first 20 search results. This does not prove absence from IGDB. Overwatch results include numerous season/collection records.
- Distractor queries Dead Space, It Takes Two and Fortnite also have multiple exact-name records. The Finals did not yield an exact match within the bounded results.

Other eligible abstentions by expected subject: GTA VI 6; Roblox 3; Knight Online, Strands, Counter-Strike 2 and League of Legends 2 each; Split Fiction, PUBG: Black Budget, Wardogs, PUBG DED.NET, Minecraft Dungeons II, BOMBANANA!, Battlefield 6, ARC Raiders, Valorant and PUBG: Battlegrounds 1 each. Individual titles, IDs, reasons and decisions are in the JSON record.

## Conclusions and limits

Actual authentication, current field decoding and image retrieval work. Existing strict acceptance correctly refuses ambiguous game identities. Coverage is lower with provider data than with the synthetic catalog. Do not relax rules solely to raise coverage.

This measures a prepared catalog, not automatic discovery from an empty catalog or production worker throughput. Queries were seeded with known labels, so the percentage must not be marketed as end-to-end discovery coverage. The same calibration corpus was reused; 38/38 does not establish population precision or the 98% target statistically. Labels assess article subject, not factual accuracy of article claims. All accepted decisions were reviewed against the existing subject labels and titles. Some provider aliases are broad or edition-related (for example Counter-Strike and Counter-Strike Global Offensive attached to CS2); they warrant a separate holdout before enabling cards.

The previous concise evidence has no per-article hashes, so historical content identity cannot be proved. The same 100 IDs exist and replaying the fixture still gives 41 correct/0 wrong. Current hashes are retained for future comparisons.

Validation: 14/14 existing game-card tests passed; validation script syntax passed; fixture replay 41/0; real integration run completed. Full application/deployment/build gates were not rerun because runtime source was unchanged. Earlier 536/42 results remain historical, not rerun claims. No temporary database, server, build or downloaded image artifact was created for this run. Feature visibility was never written, and no production server was changed. Keep visibility disabled; production readiness is not asserted.

Reproduce using Node's --env-file pointing to the private credential file, then scripts/check-game-cards-igdb.mjs READ_ONLY_DATABASE REPORT_JSON. This performs real requests, uses the existing API client, and opens SQLite read-only. The metrics JSON contains provider metadata and public article evidence only.
