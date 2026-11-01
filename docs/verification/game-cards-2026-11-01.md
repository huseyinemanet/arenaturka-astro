# Game cards local verification, 2026-11-01

No production deployment, production feature activation, credential changes or live data writes were performed. The default card flag is off. Existing unrelated editor/automation work was preserved.

## Recognition calibration

100 public articles were selected: the latest four available articles per category (95 total), plus five additional GTA 6 articles. Titles and introductions were reviewed for primary subject; the checked-in fixture records the judgments. The input is the existing local public archive, not current production. The initial rule set had two false positives (a general concept article and a studio-wide sales article); requiring primary-sentence evidence removed them. A further guard abstains on comparison headlines even if the second game is unknown to the catalog.

Final result with the explicit test catalog: **41 suggestions, 41 correct, 0 incorrect, 59 abstentions**. Precision on suggested cards: **100%**; overall coverage: **41%**. Detector p95 was approximately **1 ms/article** on this Mac. This set was used to calibrate the rules, so it is not an independent holdout estimate. Live IGDB discovery, catalog ambiguity and actual metadata completeness remain unverified because no IGDB credentials were available.

## Runtime and migration

The existing local archive has an older incompatible migration ledger (missing `minimum_reader_version`). It was opened read-only and was not repaired or stamped. Instead, an isolated schema-v20 database was created and populated with 3,058 public articles, anonymized test authors and their categories. Upgrading this copy to v21 preserved its article count. A v20 migration reader accepted v21 and old-style article writes correctly marked matching state.

Real built-server checks covered unauthenticated requests, invalid CSRF, foreign Origin, independent visibility, authenticated preview, stale configuration rejection, stale article assignment rejection and successful manual assignment. The existing public response reads local metadata and never invokes the provider.

HTTP performance was sampled sequentially on loopback with an independently running content worker. Values are local observations, not production SLAs. Latest measurements are recorded in `game-cards-metrics.json`.

## Visual checks

The real article template was inspected at 360, 393, 768 and 1440 pixels: no page/card horizontal overflow. Cover widths were 80px on mobile and 112px on desktop. Missing cover and missing metadata were inspected. A 176-character unbroken title and long platform label still wrapped at 360px. Public preview data was explicitly labeled as a fixture. Screenshots use a neutral missing-cover placeholder, not live IGDB artwork.

## Checks and limitations

- The feature tests cover Turkish suffixes, boundaries, ambiguity, local alias preservation, source collisions, stale content/catalog rejection, manual locks, capacity independence, lease takeover, retry/resolution, provider authentication failures and unknown-game comparisons.
- Full application tests, Astro typecheck, production build and Python deployment tests are required before the source commit. Final totals are recorded in `game-cards-metrics.json`.
- Two existing tests required their schema-version expectation to move from 20 to 21. One pre-existing search test assumed adjacent HTML attributes and failed after the already-committed `autocomplete` change; its value assertion now allows intervening attributes.
- Real IGDB OAuth/search/refresh was not executed. Provider responses were tested with controlled fixtures; current field names were checked against official documentation.
- No actual previous production image was run locally. Its release gate must still pass if deployment is later authorized.
- Conservative rules may skip valid comparisons, character-focused headlines and names absent from IGDB/local aliases. General-language AI inference was intentionally not added.
- Temporary databases, private test sessions, processes, build outputs and copied migration directories are removed after successful verification. Only source, compact metrics and the requested preview screenshots are retained.
