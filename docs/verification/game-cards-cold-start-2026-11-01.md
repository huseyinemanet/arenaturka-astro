# Empty-catalog discovery verification, 2026-11-01

## Verdict

Do not enable automatic cards in production. The empty-catalog run produced 47 proposed cards: 36 correct and 11 incorrect against the same 100 reviewed subject labels. Precision is 76.6%, below the 98% target. Correct coverage is 36/72 eligible articles (50%); 53 articles received no card. The earlier prepared-catalog 38/38 result did not test discovery safety.

These are preview decisions, not published cards. Visibility remained `0`; public reads were asserted to return null for every article. No deployment or application-runtime change was made.

## Method and isolation

A fresh disposable SQLite database was created using the current migrations. Only the 100 public articles, their categories and tags were copied from the source opened read-only. The game and alias tables were asserted empty. A synthetic local author avoided copying member data. The actual background queue, lease commits, scheduleGames, runGameChunk, discoveryQueries, provider client, metadata repository and detector ran unchanged. Labels selected corpus IDs and scored results only; neither labels nor previous games/aliases entered discovery. No local_verified aliases were added.

Each current article hash matched the previous real-IGDB run, including title, content, excerpt, category and tags. The previous report's accepted provider IDs were used only for scoring; all 11 mismatches were inspected against the article subject. This remains a calibration sample, not an independent holdout or an article factual-accuracy audit.

The run ended only when currently due work drained. It did not advance the clock or bypass 7/30/90-day candidate retry deadlines. A delayed retry's eventual outcome is not included. Network failures were zero.

## Measurements

| Metric | Result |
| --- | ---: |
| Duration | 149.6 seconds |
| Completed worker chunks | 574 |
| API requests | 149: 1 token + 148 searches |
| HTTP/API errors, 429s | 0, 0 |
| Discovered catalog records | 34 |
| Local verified aliases | 0 |
| Correct decisions | 36 |
| Incorrect decisions | 11 |
| Precision among proposed cards | 76.6% |
| Eligible articles | 72 |
| Correct coverage of eligible articles | 50% |
| Correct fraction of all 100 articles | 36% |
| Proposed-card fraction (including wrong) | 47% |
| No-card decisions | 53: 47 ambiguous + 6 unmatched |

Of the 72 eligible articles: 36 correct cards, 6 wrong cards, 30 no cards. Of the other 28: 5 wrong cards, 23 correctly withheld cards.

203 distinct discovery candidates were recorded: 34 resolved, 114 not_found and 55 pending with no remaining article links. Those 55 are detached candidates left when an article receives a card and the worker deletes its discovery links; they are not an unprocessed active backlog. None of the final article links points to a pending candidate. The worker stores duplicate exact-name ambiguity as not_found, so that status must not be interpreted as proof the game is absent from IGDB.

## All incorrect assignments

| Article ID | Subject | Wrong game | Cause |
| --- | --- | --- | --- |
| 2094 | Cosmic Horror concept | Hole: Bottomless | Provider alternative name matches a general concept |
| 2095 | Bloody Mary quest in the article's Split Fiction context | Bloody Mary | Quest/character title mistaken for a separate game; body explicitly names Split Fiction |
| 3500 | Pokémon Winds and Waves | Pokémon Winds | Query shortening accepts only part of the compound subject; strict single-primary-game policy requires withholding |
| 4165 | Lanterns television episode | Lanterns | Television/game namesake without entity-type validation |
| 4209 | BOMBANANA! Roblox experience | Roblox | Platform substituted for specific experience; early platform match stops further discovery |
| 4249 | Buddy film | Buddy | Film/game namesake |
| 4277 | Hazelight Collection: three games | Split Fiction | Incomplete catalog masks other games, and first body game is treated as sole subject |
| 4295 | Steam client notes feature | Steam | Platform/game namesake |
| 4312 | GTA VI character Lucia Caminos | Lucia | Character's shortened name mistaken for unrelated game |
| 4317 | Rockstar researching GTA VI's Leonida | Rockstar! | Company name mistaken for game |
| 4319 | Rockstar interview about GTA VI | Rockstar! | Company name mistaken for game |

Exact API-name matching establishes a real game record but not that the article is about that game. Current title-prefix and first-body-prefix acceptance cannot make that distinction. This is the principal failed requirement.

## Why 30 eligible articles received no card

The following primary-cause groups are disjoint; individual articles can have additional blocking signals.

| Primary cause | Count | Article IDs |
| --- | ---: | --- |
| Expected game not accepted into catalog | 9 | 866, 1824, 2777, 2778, 2779, 3862, 4139, 4202, 4206 |
| Comparison/multiple-subject heuristic rejects title | 13 | 956, 957, 2459, 2531, 2533, 3844, 4185, 4233, 4294, 4313, 4314, 4318, 4324 |
| Irrelevant discovered names create extra title candidates | 2 | 4225 (Arc), 4276 (Steam) |
| Short alias lacks matching category/tag support | 2 | 3934, 4271 (CS2) |
| Version number treated as sequel/edition suffix | 1 | 4275 (ARC Raiders 2.1.1) |
| Insufficient name evidence in title/lead | 3 | 4232, 4279, 4287 |

The nine catalog misses break down as follows:
- Mad Max and Prince of Persia: The Lost Crown: multiple exact-name records; no automatic identity selection.
- Overwatch 2 (three articles) and Blox Fruits: no exact accepted name within the bounded search response, not proof of database absence.
- PUBG: Black Budget: generated queries retain the company prefix, such as Krafton PUBG: Black Budget, rather than extracting the game phrase.
- PUBG DED.NET and Minecraft Dungeons II: leading-word discovery searches Krafton or İngiltere, plus the broader category game, and never searches the specific game name.

The comparison heuristic wrongly treats phrases like “Hatalar ve Çözümleri” or “Tema Kelimesi ile Normal Kelime” as multiple games. Short-name checks reject CS2 despite the category being the canonical Counter-Strike 2 rather than the alias itself. Some are intentional abstentions; others are overly broad rules.

## Comparison and next decision

Prepared real catalog: 38 correct, 0 incorrect, 62 abstentions.
Empty catalog: 36 correct, 11 incorrect, 53 abstentions.

The two previously correct cards lost were ARC Raiders article 4225 and Battlefield 6 article 4276: newly discovered unrelated Arc/Steam records make the title ambiguous. Thus catalog contamination damages both precision and coverage.

A separate fix should address entity/context verification before catalog admission and card acceptance, preserving the full game phrase and requiring unresolved competing subjects to force abstention. Platform, company, character and film matches must not win solely through exact names. Only after these safety issues should comparison/short-alias/version rules be adjusted to improve coverage. No algorithm fix was made as part of this requested measurement.

## Verification and cleanup

14/14 existing game-card tests passed, harness syntax and diff checks passed. Full application/build/deployment tests were not rerun because application code was unchanged. The isolated database was closed and its temporary directory removed in finally. No persistent worker, preview server, downloaded cover, dependency copy or build was created. Existing user changes were preserved. Raw evidence includes all article hashes, decisions, candidate reasons and sanitized provider search results; no credential/token data is recorded.

Reproduce with Node --env-file pointing to the private environment file, then scripts/check-game-cards-cold-start.mjs READ_ONLY_DATABASE REPORT_JSON. It deliberately requires completion of all currently due work and fails if the safety cap is reached. Cards remain disabled throughout.
