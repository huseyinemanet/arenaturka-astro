# Ne Oynasam?

`/ne-oynasam` provides an anonymous, read-only recommendation flow. The three
modes share `recommendations.mjs`, a pure rule engine, and a cached public catalog
projection. No schema or production data changes, external AI calls or price
lookups occur in requests. The GET-only public API is explicitly exempted from
admin middleware; other API methods and routes retain their existing protection.

Hard filters: platform-specific release, supported game mode, positive Turkish
language evidence, confirmed free status, selected genre, known duration, explicit
exclusions and locally hidden IDs. Missing data never satisfies a hard filter.
Managed releases override source dates on the same platform, including hidden,
canceled, delayed and imprecise dates. Only exact, elapsed regional dates qualify
as playable. Upcoming matches are separate and link to the existing profile's
follow/calendar controls. DLC, expansions, bundles and version children are excluded.

Soft dimensions are normalized over answered criteria: experience 30, genre 20,
source similarity 15, duration 10, available rating 10, unseen discovery 5. No
invented affinity score or percentages are displayed. Experience signals are
explicit genre/theme heuristics, described as such. Series are limited to two
results. Surprise samples from up to 40 best unseen eligible candidates before
repeating. The main flow returns one lead and up to six alternatives.

Device storage key: `arena-advisor-v1`. Stores preferences, up to 100 saved games,
2,000 seen/hidden IDs and six recently opened profiles; request histories are
bounded to the most recent 500 IDs per list. No account synchronization in phase 1.
Storage denial leaves the current session usable. Toast actions undo saves/hides.
Analytics emits only whitelisted `advisor_start`, `advisor_results` and
`advisor_open` events through existing production-only GA. No preferences or search
text are sent to analytics. Results counts support no-match analysis.

Deliberately deferred: session duration, difficulty, relaxed pace, hardware,
precise local/online party capacity, paid price brackets, subscriptions, AI
classification, editor controls, account sync, editorial landing pages and natural
language input. Existing main-story estimates support evening/weekend/long filters.
No inferred negative language-support assertion is made. Free source records expire
after seven days; explicit editor overrides take precedence.

Verify with `node --test scripts/game-recommendations.test.mjs`, full
`npm run verify:release` and deployment Python tests. Production publication remains
an independent release workflow; ordinary Git push does not deploy.

The API uses recommendationById for the seed preview. recommendationsFor reads
the public scoring catalog and validates translations for the selected results
in one SQLite snapshot. recommendationCatalog alone contains editorial summaries
only. The scoring pass places each game in at most one group based on the
selected platforms. Series limits are applied independently after sorting.
