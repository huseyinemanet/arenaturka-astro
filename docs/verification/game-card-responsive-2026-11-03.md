# Article game card responsive verification

- Reviewed preview/game-card-design through 5cd5bcb, including current-post exclusion from related counts and the accepted card styling.
- Local ARC Raiders PvE article checked in browser at 320x844, 390x844 and 430x932. No horizontal document overflow; cover/title, score divider, single-column inline details, wrapped platform names and outline store buttons render correctly. No additional mobile change required.
- Desktop 1456x853: two detail columns; cover, title information and scores share the same vertical center (within 0.01px). Temporary viewport override reset.
- npm run verify:release: 606 tests passed, zero failures; Astro check zero errors/warnings; production build and canonical-origin validation passed.
- Python deployment suite: 62 tests passed.
- Server checkout clean at fbf1ca0 before release, running matching image revision. Publish only via the canonical Git release entrypoint; its release-state records the final runtime gates.
