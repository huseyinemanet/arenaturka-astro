# Context validation fix and empty-catalog comparison

Local-only change. No deployment, visibility enablement, new dependency, AI service, schema migration or user-data mutation. Rules version changed from rules-1 to rules-2 so the existing worker rescan mechanism reevaluates earlier automatic decisions. Existing manual assignments remain authoritative.


## Final measured comparison

| Same 100 articles | Previous empty catalog | Rules 2 empty catalog |
| --- | ---: | ---: |
| Correct cards | 36 | 24 |
| Wrong cards | 11 | 0 |
| No card | 53 | 76 |
| Observed precision | 76.6% | 100% (24/24) |
| Eligible-content correct coverage | 50% (36/72) | 33.3% (24/72) |
| Total-sample correct coverage | 36% | 24% |
| Discovered records | 34 | 12 |
| API requests | 149 | 174 |
| Worker chunks | 574 | 335 |
| Elapsed seconds | 149.6 | 175.4 |

Final requests: one token plus 173 searches, no errors or 429s. More abstentions leave more candidate queries eligible for research, increasing API usage. This is a quality improvement, not a claim of lower API cost. 47 decisions were ambiguous and 29 unmatched. All 48 eligible but unrecognized articles and all 28 noneligible articles received no card. Of 203 candidate rows, 12 resolved, 161 remain on the existing retry schedule (including context rejections), and 30 pending rows are detached from article links; no active pending backlog remained. Future retries were not run. Both live runs observed the same 24/0 result.

## What changed

An exact provider name no longer admits a game to the catalog on its own. The worker checks up to 20 latest linked automatic articles and requires at least one to satisfy shared subject validation. Analysis occurs outside the write transaction. Before admission, the lease-backed commit verifies that supporting content version, work generation, manual-control version and candidate linkage remain current. A concurrent edit invalidates that evidence instead of admitting a stale match. Context rejection is recorded as context-unverified with the existing retry schedule, separate from API failures.

Automatic acceptance requires all of: a canonical/alternative name at the start of the title, that name in the lead, and unique category/tag support for the same game identity. A category using the canonical name can corroborate a title using an alias, such as CS2. Software/hardware/film/television categories veto automatic matches; collection/compound-subject markers abstain. No blacklist of the eleven observed wrong game IDs, article IDs or titles was introduced. The same guard applies to existing catalog records during detection; existing catalogs are not deleted.

The conservative cost is intentional: generic categories with no supporting tag, games mentioned only in the body, or different aliases between title and lead may receive no card. Film categories can also suppress genuine licensed-game news. A positive tag is still editorial evidence, not universal proof of subject identity. This remains a heuristic and should not be described as eliminating every possible false positive.

## Reproduction

The same 100 source article hashes must match the previous live-provider test. Each run creates a fresh migrated SQLite database and asserts zero games and aliases, copying only public article data and categories/tags. Actual queue, worker, provider and repository code run unchanged by the harness. Expected labels and previously verified IDs are used only after processing to score results, never to seed queries. All public card reads are asserted null. No future retry date is accelerated. The temporary DB is closed and removed in finally.

The final bounded implementation was retested with actual IGDB requests after an initial live validation. The initial validation also gave 24 correct and zero wrong. Previous raw evidence is preserved separately; the final v2 record includes candidate context error details.

## Interpretation

All eleven earlier false positives are withheld: Cosmic Horror/Hole: Bottomless; the Split Fiction quest/Bloody Mary; Pokémon Winds and Waves/Pokémon Winds; Lanterns television/Lanterns game; BOMBANANA/Roblox; Buddy film/Buddy game; Hazelight Collection/Split Fiction; Steam software/Steam game; Lucia Caminos/Lucia game; and both Rockstar company/Rockstar! matches.

The net coverage loss comprises sixteen formerly correct cards withheld and four recovered correct cards. The recovered IDs are 3934 and 4271 (CS2 category support shared across aliases), 4225 (ARC Raiders no longer blocked by unrelated Arc), and 4276 (Battlefield 6 no longer blocked by the unrelated Steam game).

Newly withheld IDs: 865, 867, 952, 958, 2532, 2534, 2780, 2877, 2878, 2879, 2880, 3910, 4043, 4250, 4278, 4322. These cover generic/mismatching categories, missing matching lead evidence, and non-game category vetoes. The JSON evidence carries each decision, evidence flags, generated queries and candidate errors.

No coverage-oriented loosening was applied. This is the same calibration corpus used to discover the defects, not a holdout. Zero observed errors in 24 cards is not proof of population precision >=98%. A new independent sample is still needed before considering production visibility. Company/character names are rejected here through context mismatch, not by a general-purpose entity recognition model.

## Verification scope

Final local release gates passed: 539 application tests, typecheck with zero errors/warnings, production build. All 42 deployment tests passed locally. The 17 focused game-card tests include namesakes, missing context, category veto, compound subjects, canonical/alias corroboration, rejection before catalog admission, and an edit between network analysis and commit. No deployment script was run. Concurrent editor/automation changes were preserved, not committed with this patch. The full workspace gates included those pre-existing changes; they are not an isolated clean-checkout claim.

Generated build output and owned temporary logs/databases are removed after validation. Private credentials remain outside Git. No browser or preview server was opened for this change.
