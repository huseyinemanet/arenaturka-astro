# Article game card details

- IGDB fields verified against current official API documentation and a successful live read of ARC Raiders (185258). Turkish Interface/Subtitles, 30 October 2025 first release, multiplayer/co-op, themes and Steam/PS/Xbox product links were present.
- Full local release verification: 606 tests pass; Astro reports 0 errors and 0 warnings; canonical production build passes. Python deployment tests: 61 pass.
- Desktop and 390px mobile visual checks used an isolated synthetic article database with the real card component. Mobile document width remained 390px, card 350px. Owned tab and preview server closed afterward.
- Added regressions cover omitted language data, score sample counts, company-role merging, store URL validation and exclusion of draft/archived/hidden/stale assignments from related-content counts.
- No current-price feed, payment model, cross-play, notifications, gallery or manually maintained status fields were added. Content is counted as matched articles, without inferred news/guide classification.
