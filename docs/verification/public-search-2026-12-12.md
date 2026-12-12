# Public search

Grouped version-2 autocomplete and /arama/<query> use the same ranked search.
Version-1 responses remain arrays for previously opened pages. Games include
editorial names and verified aliases; current public article assignments can
resolve game intent. Article relevance precedes created_at and stable ID order.
Game typo suggestions preserve numeric identity and require explicit selection.

Migration 0030 adds a derived SQLite FTS5 index and SQL-only write triggers.
No original article, alias or game data is changed. Previous readers from v25
remain permitted; the canonical release must verify the actual previous image
on the upgraded copy. The index persists through image rollback and old writes
continue maintaining it. No request-time DDL or external search service is used.

The initial full-body scoring prototype failed the latency target (p95 1811 ms).
FTS candidate selection plus title-only ranking measured p95 124 ms, maximum
134 ms on the Mac, with 8,000 synthetic posts (~3.2k characters each) and 8,200
games, exceeding twice the observed production counts (3,971 and 4,093).
Reproduce with node scripts/check-site-search.mjs; it creates/removes its own DB.
This is a synthetic local measurement, not a production latency guarantee.

Targeted tests cover relevance/recency, Turkish text, verified aliases, editorial
names, duplicate slugs, pagination, visibility, typo identity, API compatibility,
index maintenance, transactional rollback and legacy-row index backfill.
Browser checks use a disposable synthetic database. Tablet keyboard Down/Enter
opened the game profile; mobile 390px showed the typo suggestion without overflow
and Escape returned focus to the search trigger.

Final local release gates: 764 application tests, Astro typecheck (zero errors),
production build, 115 deployment Python tests and 187 automation Python tests
passed. Built HTTP checks confirmed filter-preserving no-JS redirects, noindex
and page-two content. Final desktop panel at 1479px measured visually as 480px.

The first production browser check found a stale client asset: both stylesheet
and script still used the November article-navigation cache key. Bump both to
public-search-20261212 so the deployed version-2 client is fetched without asking
visitors to clear their caches. The server search page already resolved GTA 6
to its catalog profile and 155 published articles during this check.
