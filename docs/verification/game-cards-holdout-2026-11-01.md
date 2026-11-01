# Unchanged-rules holdout: 100 different published articles

## Result

Rules 2 was not modified. A fresh, empty-catalog real-IGDB run on 100 different published article IDs proposed 11 cards, all correct against labels frozen before execution. No incorrect card was observed; 89 articles received no card. Visibility stayed `0`, and public reads returned null for all articles. No deployment was performed.

| Measure | Previous rules-2 calibration sample | New holdout |
| --- | ---: | ---: |
| Articles | 100 | 100 |
| Eligible single-video-game subjects | 72 | 30 |
| Correct cards | 24 | 11 |
| Incorrect cards | 0 | 0 |
| No card | 76 | 89 |
| Observed precision among proposed cards | 100% (24/24) | 100% (11/11) |
| Correct coverage among eligible articles | 33.3% | 36.7% |
| Correct fraction of the entire sample | 24% | 11% |
| Catalog games | 12 | 3 |
| API requests | 174 | 163 |

All 70 noneligible articles were withheld. Of the 30 eligible articles, 11 matched and 19 were withheld. The higher eligible-content percentage is a sample-composition difference, not an algorithm improvement. The lower all-article fraction reflects far more non-game content in this sample.

## Selection and labels

Before executing detection, select the latest 100 published posts by descending ID outside the original 100 IDs. The resulting IDs span 4311 to 4092, with gaps. Selection is deterministic and temporal, not random or balanced by game. No overlapping IDs or exact whitespace-normalized body duplicates exist against the original corpus; the selected 100 also contain no exact duplicate bodies within the sample. Near-duplicate topics were not removed or selected based on matching results.

The assistant reviewed every title and lead before execution and read the full text of ambiguous items. This is not an independent human labeling panel. The fixture freezes labels, selection method, timestamp and per-article content hashes. Labels assess the subject of the stored article, not the truth of its claims. All 100 hashes were checked again inside the isolated test.

A video-game card is eligible for one clear game subject, including game-related esports, music, merchandise and character news. Pure software/hardware/film/TV content, franchise-only adaptations and multi-game topics are ineligible. Specifically: 4142 describes a Battlefield franchise film without a particular game; 4158 concerns a Minecraft/Elden Ring mod; 4220 covers two adaptations; 4115/4107 concern the physical tabletop game Riftbound, not the League of Legends video game. These choices were frozen before seeing outputs. Article 4180 was counted eligible for Battlefield 6 based on its body, despite its studio-led headline.

Sixteen of the 30 eligible articles concern GTA VI. Similar stories, including the two second-hand-CPU/Valorant ban reports, remain correlated. This is a record-disjoint holdout from the earlier measured corpus, not a topic-disjoint sample, a new-game discovery benchmark, or a representative random sample of the entire archive. Historical unrecorded incidental processing is not asserted absent.

## Execution and unchanged runtime

The harness gained an optional frozen fixture argument and runtime hash evidence; application modules were unchanged from commit 142c2d5. Detection, worker, provider and repository hashes in the metrics were checked against that commit. No aliases, game IDs or expected labels were passed to discovery. Existing verified IDs are used only for scoring after the run; a new subject with no known provider ID would require canonical-name scoring and manual review. All 11 actual matches here have known verified IDs and were reviewed against the frozen subjects.

The actual scheduler, queue, lease-backed worker, repository and IGDB client ran in a fresh migrated SQLite database. Only the 100 public articles and their categories/tags were copied from a read-only source. Games and aliases started empty. No local_verified aliases or manual assignments were added. The run drained all currently due work without advancing future retry deadlines.

Elapsed time: 163.8 seconds. Completed chunks: 216. Requests: one token plus 162 searches, zero API errors or 429s. Candidate states: 3 resolved, 159 not_found (including context rejections), 5 pending but detached from article links. There was no active pending backlog. Decision states: 11 matched, 25 ambiguous, 64 unmatched.

## Matches and misses

Correct cards: GTA VI in 4297, 4298, 4300, 4302, 4303, 4305, 4309 and 4310; ARC Raiders in 4112 and 4140; Battlefield 6 in 4182. Only three game identities were exercised positively, so 11/11 is weak evidence for broad generalization and does not establish population precision >=98%.

Primary reasons for the 19 eligible abstentions (disjoint grouping, other signals can coexist):

| Reason | Count | IDs |
| --- | ---: | --- |
| Title does not start with the game name | 7 | 4127, 4141, 4153, 4163, 4167, 4180, 4311 |
| Comparison/collection heuristic over-blocks a single-game article | 6 | 4296, 4299, 4301, 4304, 4306, 4307 |
| Specific sequel does not match the base-game category | 2 | 4161, 4186 |
| Matching title name is missing from the lead, including different aliases | 2 | 4229, 4308 |
| Calendar range mistaken for edition/sequel suffix | 1 | 4136 |
| Candidate extraction never asks for the actual game (2XKO) | 1 | 4116 |

The Minecraft Dungeons II records were found but rejected for context because the category is Minecraft. For 2XKO, generated queries were League of Legends and Riot, not 2XKO. These misses were not corrected during or after testing. Broad phrase-based abstention and category dependence remain the principal coverage limitations.

## Verification and cleanup

17 focused game-card tests passed; harness syntax and Git diff checks passed. Full application/build/deployment gates were not rerun because only the validation harness, fixture and evidence changed; the prior 539/42 gate results remain historical. All application game modules were verified unchanged. Temporary database and owned selection/log files were removed. No build, browser or preview server was created. Private credentials remain outside Git, and artifact leakage checks passed. Concurrent user changes were preserved.

Reproduce: node --env-file=PRIVATE_ENV scripts/check-game-cards-cold-start.mjs READ_ONLY_DATABASE REPORT_JSON scripts/fixtures/game-cards-holdout-2026-11-01.json. Keep visibility disabled; this report is not deployment approval.
