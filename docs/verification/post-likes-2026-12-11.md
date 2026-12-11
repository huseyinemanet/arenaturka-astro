# Article likes — 11 December 2026

- `npm run verify:release`: 750/750 tests, typecheck with zero errors,
  production build and canonical-origin verification passed.
- `python3 -m unittest discover -s deploy -p 'test_*.py'`: 110 passed.
- `node scripts/check-post-likes-http.mjs`: passed public guest/member routing,
  Origin/CSRF, simultaneous idempotent requests, restart durability, actual
  password login merging all guest likes, retired-cookie rejection and unlike.
- Browser QA used a synthetic disposable local database: guest 0 → 1, reload
  remained 1, password login preserved 1, member unlike returned 0. Screenshot
  review confirmed the shared outline Control immediately left of Edit with
  matching height/border/hover, and the guest control at the right edge.
- Owned preview tab closed and preview process stopped; synthetic database removed.
- Migration is additive and remains readable by the v25 compatibility baseline.
  Runtime publication must pass the canonical release.py gates, including the
  new post-likes-persistence-and-login gate. Production evidence is recorded by
  release.py in deploy/release-state.json, not inferred from local verification.
