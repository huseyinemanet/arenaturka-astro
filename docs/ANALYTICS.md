# Admin GA4 reporting

`/admin/analytics` uses the existing Admin/Management layout and admin middleware,
including the 12-hour elevation policy. GET `/api/analytics/historical?period=7d`
and `/api/analytics/realtime` are private/no-store and additionally check
`locals.admin`. No public tracking code, events, cookies or collection change.

## Google setup

1. Enable Google Analytics Data API in the existing Cloud project.
2. Create a dedicated service account without project IAM roles. Create a JSON key.
3. In GA4 Admin > Property access management add that service account email as
   Viewer, only on the ArenaTurka property. Cloud IAM access alone does not grant GA access.
4. Set runtime `GA4_PROPERTY_ID` to the numeric property ID (not `G-...`) and
   `GA4_SERVICE_ACCOUNT_JSON` to the single-line JSON service account credentials.
   Never prefix these with PUBLIC_, put them in Git, paste them into the admin UI,
   or pass them as build arguments. The SDK is lazily imported only on the server.
5. For local execution load a private ignored env file into the Node process.
   Production Compose accepts an optional `.ga4.env` file; provision it with mode
   0600 during a separately authorized configuration operation. A future normal
   Git release activates it. No deployment is part of this change.
6. Validate the dashboard and service account read-only requests. Missing/invalid
   configuration displays setup; insufficient access displays a redacted error.

The credential parser only forwards client_email/private_key to Google auth,
never arbitrary credential JSON endpoint fields. Workers already use environment
allowlists, so GA credentials are confined to the supervisor/web process.

## Reports and meaning

Primary user counts are `activeUsers`, explicitly labeled. Today, yesterday, 7-day and
30-day counts are independent aggregate reports, never sums of daily unique users.
`newUsers` and `screenPageViews` are selected-period totals. This is the existing
web property's page views; no app stream is added. Channels use
`sessionDefaultChannelGroup` + `sessions`; source/medium use `sessionSource` and
`sessionMedium` + `sessions`, labeled as sessions. Country, city and device use
activeUsers; these rows need not sum to the unique total. Location lists and
source/medium lists show the top 20. Realtime uses activeUsers and an explicit
29-to-0 minute range, inclusive.

Date ranges are today/today, yesterday/yesterday, 6daysAgo/today and 29daysAgo/today.
Google resolves these in the property's reporting timezone; response metadata
provides the displayed timezone. Today is incomplete. Trend rows use GA dates,
not the server or browser calendar. GA may omit empty date rows and apply privacy
thresholds. Threshold/data-loss flags are surfaced without exposing raw metadata.

Page reports group by pagePath, without query strings or visitor identifiers.
The highest 10,000 paths are matched against published CMS slugs and current CMS
titles, then the top ten articles are returned. Unknown/private paths are discarded.
If GA has more paths than this limit, a truncation notice is displayed. Historical
renamed/removed paths are not merged into current articles. No visitor IP or
individual user identifiers are requested or stored.

## Capacity and failure behavior

Process-memory cache follows the current single-web-process architecture: 10-minute
historical and 45-second realtime TTL, fixed keys (four periods plus summary and
realtime), shared in-flight promises. Errors are negatively cached for 45 seconds.
At most two upstream calls and 60 attempts/minute are allowed per web process;
Google quota exhaustion opens a per-category circuit for 60 seconds. Returned
quota metadata is checked for exhaustion. There is one bounded jittered retry for
transient errors, five-second SDK call deadlines, an eight-second outer deadline (including auth initialization) and disabled SDK retries. Timed-out underlying calls retain their capacity permit until settlement. Errors
never return provider messages, stack traces or credentials. Cold historical
reports make 12 requests; cached summaries reduce subsequent periods to eight.
No historical polling: only navigation/filter/manual refresh. Realtime polls every
45 seconds while visible, with a 15-second browser deadline. This does not add
network work or the SDK to other admin/public pages.

Cache/circuit limits are per process and reset on restart. Before adding multiple
web replicas, replace these with shared bounded storage/distributed single-flight.
No Redis or schema changes are introduced for the present single-process runtime.

## References

- https://developers.google.com/analytics/devguides/reporting/data/v1/quickstart
- https://developers.google.com/analytics/devguides/reporting/data/v1/api-schema
- https://developers.google.com/analytics/devguides/reporting/data/v1/realtime-api-schema
- https://developers.google.com/analytics/devguides/reporting/data/v1/quotas
- https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/DateRange

The configured uploaded certificate expires on 30 October 2027. Rotate it before
expiry; preserve the working key until its replacement is verified.

Tests: `scripts/ga4-data.test.mjs` covers configuration allowlisting, aggregate
semantics, TTL/single-flight, quota circuits, retries, errors and article matching.
Existing tracking tests remain unchanged. Run the normal `npm run verify:release`
and deployment Python tests before pushing. Never use a local dist as a deployment
input; production release remains exclusively the reviewed release.py workflow.

After building, `node scripts/check-ga4-http.mjs` checks actual anonymous, member,
unelevated administrator and expired-session HTTP denial, private headers and
setup-state rendering on an isolated disposable database.

## Setup verification (30 October 2026)

Cloud project: `arenaturka-site-kit`; GA4 property: `531616085` (ArenaTurka).
The dedicated `arenaturka-analytics-reader` service account has property Viewer
access and no Cloud project role. The locally generated RSA public certificate
is registered with Google; its private key stays in ignored mode-0600 `.ga4.env`.
The unusable initial browser-generated key was deleted after approval. Live
runReport (7/30 days and summary periods) and runRealtimeReport calls succeeded;
response timezone is Europe/Istanbul. No production configuration or deployment
was applied. Provision `.ga4.env` on the server only as part of the later release
preparation; the current local file is the working credential recovery source.

Desktop and 390px mobile previews used an isolated local database and real GA4
aggregate responses. Date filtering and accessible SVG/table output were checked;
the page had no horizontal overflow and no browser console errors. Because the
preview database has no published articles, its news ranking was empty; article
matching is covered independently by unit tests. Tracking code remains unchanged.

Final local gates: 484 tests passed, Astro typecheck had zero errors, canonical
production build passed, 40 Python deployment tests passed, and the built-server
HTTP access/setup check passed. The Analytics browser module is 2,716 bytes gzip;
the client output contains neither the private key nor the Google Data API SDK.

## Dashboard redesign (30 October 2026)

The dashboard now uses shared admin spacing, surfaces, typography, Nucleo icons
and shadcn controls, Alert and Skeleton components. Selected-period metric cards,
a realtime card, period summary strip, channel rankings, device shares, article
rankings and country/city toggles replace the original plain tables. A small SVG
chart supports metric switching, pointer/touch details, arrow/Home/End navigation
and an expandable data table without adding a chart dependency.

Verified with real GA4 responses and an isolated local database containing public
article metadata: desktop and 390px mobile layout, no page/table horizontal
overflow, metric switching, keyboard tooltip navigation, country/city switching,
and the single-day date filter. No browser console errors. All 484 tests, 40 Python
deployment tests, typecheck (zero errors/warnings), production build and built HTTP
authorization/setup check passed. Analytics client JavaScript is 5,626 bytes gzip;
client output contains neither private-key markers nor the Google Data API SDK.
Backend authentication, caching and tracking are unchanged. No deployment performed.

## Eight-metric local dashboard

The default period is today. Active users, page views, the top five published
articles and session acquisition channels are prioritized. Engagement rate is the
GA4 `engagementRate` fraction, formatted as a percentage. Average engagement time
is `userEngagementDuration / activeUsers` in seconds for the selected period,
not session duration or time per article. A zero denominator displays no average.
Returning users are queried independently as `totalUsers` with an exact
`newVsReturning = returning` filter. New users remain `newUsers`; these groups
may overlap, so they are not a partition and returning is never total minus new.
The additional returning-user report shares the historical cache, quota and
single-flight protection. No tracking or authentication changes are made.

Metric definitions: https://developers.google.com/analytics/devguides/reporting/data/v1/api-schema
Average calculation: https://developers.google.com/analytics/devguides/reporting/data/v1/predefined-reports

Reading depth uses GA4 screenPageViewsPerUser (per active user) and
screenPageViewsPerSession, including repeated views across all site pages, not
only articles or distinct pages. Per-article acquisition uses pagePath and
sessionDefaultChannelGroup with screenPageViews, filtered to the current top
five published paths, cached for ten minutes. Social combines organic and paid;
all remaining channels are retained under Other. Percentages use the returned
view total; the UI warns if Google applies thresholds or truncates rows.
