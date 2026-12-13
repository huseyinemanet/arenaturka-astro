# Public game search

The results page and the v2 suggestion endpoint share a process-local index.
Migration 31 tracks edits to game search fields, aliases and game profiles in
SQLite. Each search reads the revision. The first search after a change reads
games and aliases in one snapshot, releases the read transaction and rebuilds
the index. Searches inside a caller transaction never publish their snapshot.
Covers resolve at query time so media changes remain visible.

Token prefixes narrow the candidates before the existing full ranking rules run.
Complete, unique names identify related posts. Name lengths narrow typo candidates
without relaxing the numeric version check. Article ranking still runs on every
query, so broad article matches can dominate total time.

## Local comparison, 2026-12-13

Node 24.22.3, isolated local preview copy with 2,745 games, 8,638 aliases and
3,417 published posts. Compared 2f92f85 and the indexed implementation using
performance.now() around synchronous siteSearch(query) with default options.
No network or rendering. One warm-up pass followed by 20 passes in this order,
with nearest-rank percentiles over all 320 timed calls.

```json
["gt","gta 6","gta 6 sistem gereksinimleri","minecraft","minecrfat","half life","red dead redemption 2","rdr2","witcher","elden ring","oyun","sistem gereksinimleri","ışık","zzxyabcd","cyberpunk 2077","fifa 23"]
```

| Milliseconds | Baseline | Indexed |
| --- | ---: | ---: |
| First call (one sample) | 67.77 | 81.68 |
| Mean | 57.66 | 3.75 |
| Median | 54.64 | 1.39 |
| p95 | 88.82 | 34.22 |

The serialized responses matched across the warm-up pass. A separate comparison
of 377 queries with pagination and ordering variants also matched.
