# Search Console

`/admin/search-console` shows Google web search performance for the domain property `sc-domain:arenaturka.com`. The existing private `GA4_SERVICE_ACCOUNT_JSON` is reused server-side with the `webmasters.readonly` OAuth scope. Google Cloud must enable Search Console API and the account must have property access. Never expose credentials through PUBLIC_ variables or client bundles.

7/28/90-day periods end three calendar days before today in America/Los_Angeles. Previous periods have the same length and do not overlap. Queries request final data. Totals are independent property queries, not sums of truncated tables. Breakdown tables show up to 50 rows; anonymized queries and provider limits mean sums may differ. Position differences are absolute ranks (lower is better); CTR differences are percentage points. Empty responses are not represented as confirmed zero totals.

Published news rows load four SEO columns in bounded regex query batches per 100 visible IDs, matched to exact canonical URLs. Missing page rows mean no returned data, not confirmed zero. Drafts and archived rows do not trigger queries. API endpoints require existing elevated administrator authorization and return private/no-store responses. Query values are allowlisted, page URLs come from the database, and provider failures are redacted.

In-memory caches last 15 minutes (errors: one minute), share in-flight queries, and retain at most 128 keys. Four report loaders and two upstream calls maximum; 60 upstream calls/minute. The 12-second outer deadline includes auth; upstream permits remain held until the underlying operation settles. No schema changes, scheduled jobs or production deployment are required for local preview.

Local preview can load the existing ignored `.ga4.env` into the web process only. Keep mail delivery disabled, bind loopback, and use `data/local-preview`. Do not pass reporting credentials to workers. Tests: `scripts/search-console.test.mjs`, `scripts/check-search-console-http.mjs`, full `npm run verify:release`.

Local verification (2026-11-01): 497 application tests and 42 deployment Python tests passed; typecheck passed. Built HTTP checks verify anonymous/member/non-elevated/expired sessions are rejected and setup state is private. Live local checks verified real Google totals, period switching, published-news missing-data state, styled table expansion, Nucleo flags and device icons. Production has not been deployed.
