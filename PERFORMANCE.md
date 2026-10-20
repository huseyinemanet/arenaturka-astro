# Performance audit, 19 and 20 October 2026

Scope: local `astro-cms` checkout, Astro 7.4.1, @astrojs/node 11.1.9 standalone, React 7.1 integration, Tailwind 4 Vite integration, SQLite. No dependency upgrade or deployment is authorized by this work.

## Initial audit and priorities

The production build succeeded. `output: 'server'` and the absence of any `prerender` export mean every application page/endpoint uses SSR. Files copied from `public/` and Vite's hashed `/_astro/` files are static. The catch-all serves article, category, author, platform, search, pagination, tags and information routes. Admin, authentication, write APIs, polls, comments, sitemap and robots endpoints are also dynamic. Public pages include session-dependent navigation, configurable content, expiring comment tokens, and potentially visitor-dependent poll state. Prerendering those pages without an invalidation/session design would change behavior. Robots is an eventual prerender candidate only if its environment behavior is retained.

Evidence is in `../artifacts/astro-performance-20261019/`: source snapshot, build logs, raw Lighthouse JSON, browser network inventories and screenshots. Tests use an isolated online SQLite backup containing 3,058 posts. Media is read through a link to the local media directory. No test writes production data.

| Priority | Finding and affected files | Expected impact | Risk / decision |
| --- | --- | --- | --- |
| P0 audit | Header fragments repeat in responsive chrome (`src/lib/theme.mjs`, `src/lib/images.mjs`). | Investigate invisible image transfer and priority competition. | Browser comparison disproved duplicate transfer: identical URLs are deduplicated, and mobile Lighthouse selects 960px at DPR 1.75. A proposed picture wrapper added HTML without saving bytes and was removed. Existing viewport-aware slider behavior is retained. |
| P0 | Featured and article cover images are actual measured LCP assets. They already have eager loading, high priority, dimensions, WebP srcset and sizes (`images.mjs`). | Preserve the existing correct loading; avoid speculative preloads. | Keep Cloudinary for runtime CMS assets. Astro build-time assets cannot enumerate future uploads; local header derivatives already exist. |
| P0 | Shared classic scripts block parsing (`layouts/BaseLayout.astro`, `layouts/Site.astro`). | Fetch in parallel and execute after parsing, preserving source order. | Low; test search, feed, dialogs and slider. |
| P0 | Article comment portals use `client:load` although their form is below the initial viewport (`layouts/Site.astro`). | Avoid initial React/editor/dialog transfer and execution. | Medium; observe the actual form because invisible portal islands cannot use client:visible reliably. Keep native form fallback and preload near the viewport. |
| P0 | 7–13 font requests in browser samples; home Lighthouse loads 9 font files. Imported layout has 98 @font-face declarations, 19,644 bytes. | Consolidation/subsetting could reduce font traffic. | Deferred until matching Turkish glyph coverage, weight metrics and licensing can be validated. Many declarations are language subsets, not redundant network requests. No blind font replacement/preload. |
| P1 | Footer geolocation starts an external request immediately (`public/tema/location.js`). | Remove noncritical external work from initial navigation. | Low; start near footer visibility and preserve session cache/fallback. |
| P1 | Media metadata OR lookup has unindexed URL columns; missing exact matches scan the media library (`lib/db.mjs`, `lib/media-propagation.mjs`). | Reduce SSR query work while preserving editable metadata. | Low; additive indexes on the isolated database first. |
| P1 | Poll sidebar parses the entire document even when there are no active polls (`lib/poll-sidebar.mjs`). | Avoid a full HTML parse on those requests. | Low; preserve active-poll path. |
| P1 | Middleware buffers and reparses HTML to enhance controls (`src/middleware.ts`, `lib/ui-controls.tsx`); templates also parse and serialize large documents. | A future component migration can reduce CPU and unlock streaming. | Deferred; removing the enhancement changes forms, styling and accessibility. |
| P1 | Live read-only response checks show Cloudflare HTTP/2 and gzip for HTML; HTML with poll cookie is private/no-store; header images get 4-hour caching. Hashed Astro assets already get 1-year immutable cache in the installed Node adapter. Local Node responses lack edge compression. | Preserve private pages; document proxy compression/cache policies. | Do not cache personalized HTML or apply immutable caching to mutable named assets. The checked-in `nginx.conf` still describes the retired subdomain and must not be installed. |
| P1 | GA4 async loader is present on public production hostnames; IP geolocation uses ipwho.is. Native YouTube players load on interaction. | Third-party costs need production-host testing. | Local localhost tests exclude GA4 by existing hostname guard. Do not remove analytics or change its behavior to game scores. |
| P2 | Existing pagination limits public archives/comments; no ClientRouter/View Transitions or Astro prefetch configuration was found. | Retain pagination. Set budgets and reproducible checks. | No blanket prefetch: SSR, polls and tokens make speculative navigation costly. No content-visibility until scroll/anchor/accessibility behavior is tested. |

## Measurement constraints

Lighthouse 12.8.2 runs headless installed Chrome against a production build on 127.0.0.1:44321, using mobile defaults and the actual desktop config. These are origin-only lab results with simulated throttling, no Cloudflare compression/CDN/TLS and no GA4. They are not live user Core Web Vitals. Network conditions for Cloudinary and ipwho.is vary; a single navigation per route/device is directional evidence, not statistical proof. An early harness attempt passed `preset` as an API flag, which did not select desktop; it was discarded and rerun with the official desktop config before edits.

The local runtime is Node 26.5.0 and Chrome 155.0.8059.85. The checked-in production Dockerfile uses Node 24, so these measurements do not reproduce the production container's runtime exactly. Browser screenshots and interaction tests use reduced motion for stable comparisons; Lighthouse uses its normal motion settings.

No CrUX/RUM dataset is connected to this repository. INP cannot be inferred from Lighthouse TBT. Field LCP, CLS and INP remain unavailable. Production headers were inspected read-only; deployment configuration/source was not synchronized or changed.

Official references: [rendering routes](https://docs.astro.build/en/reference/routing-reference/), [prefetch](https://docs.astro.build/en/guides/prefetch/), and the installed Node adapter source/types. Implementation and validation results follow after comparison.

## Implemented changes

**P0, browser work and CSS:** `CommentEnhancements.astro` imports the editor, rules dialog and React only when the actual native form comes within 600px of the viewport, or receives focus/pointer interaction. Observing an invisible portal island would not work. The original textarea and rules-page link remain usable if JavaScript or the import fails. `CommentComposer.tsx` preserves text, keyboard focus and caret when delayed initialization replaces a focused textarea. Header member controls and management dialogs retain immediate hydration because their interaction is immediately available.

Shared classic scripts now use `defer`, in their existing dependency order. Analytics remains unchanged. `styles/ui.css` uses supported Tailwind `source(none)` with the existing `@source "../"`, preventing historical `dist-*` trees from generating unrelated utilities. The common generated stylesheet falls from 92,293 to 78,632 bytes (13,661 bytes, 14.8%). Total initial stylesheet decoded bytes fall from 268,531 to 254,870. The application still scans all of `src`, including imported template JSON and registry components. See [Tailwind source detection](https://tailwindcss.com/docs/detecting-classes-in-source-files) and [split-import configuration](https://tailwindcss.com/docs/preflight/).

**P1, server and noncritical work:** footer geolocation starts when its parent comes within 400px of the viewport, retaining the one-hour session cache and existing provider/failure behavior. The parent is observed because an empty location paragraph has no height. Additive indexes on `media.original_url` and `media.cloudinary_url` turn the metadata lookup from `SCAN media` into `MULTI-INDEX OR`. A five-sample isolated benchmark of 1,000 existing-media lookups has median 202.52 ms before and 4.92 ms after. This measures one query workload, not total TTFB. Pages without active polls avoid an unnecessary full-document sidebar parse. Anonymous HTML without another explicit cache policy receives `private, no-cache`; session/poll/private API policies remain `private, no-store`.

**P2, regression gates:** `npm run performance:check -- <report-directory>` reads the saved Lighthouse JSON and validates page-specific transfer, decoded JavaScript/CSS, request-count and CLS budgets. It rejects missing reports, runtime errors and mislabeled device configurations. Baseline reports intentionally fail the new CSS and article JavaScript/transfer/request budgets. A `--strict-cwv` option also fails outstanding lab LCP/response-time goals; without it, these are printed as warnings. This is an executable check ready for a future CI pipeline, not a scheduled monitoring system. No CI configuration exists in this non-Git workspace.

## Validation and limitations

- Final production build passes. Project dependency versions and lockfile are unchanged. Extra Lighthouse/font-inspection/typecheck tools were installed only under the audit artifact directory.
- The full test suite has 230 passing tests and one pre-existing failure (231 total). `delete-content.test.ts` expects `/admin/yazilar`; the current implementation returns `/admin/haberler`. The same failure reproduces against the original source snapshot. The new location-observer test verifies no early network request, parent observation, localization and disconnection.
- The project has no configured typecheck command. An isolated @astrojs/check run, scoped to `src` and `scripts` so historical build artifacts are excluded, reports 121 errors before and after. The normalized diagnostic multiset is identical; no new diagnostics. Existing issues include missing `Astro.locals` declarations and Node typings.
- Browser checks cover actual load-more, autocomplete and keyboard selection, deferred footer location, delayed editor loading with typed-content/focus preservation, emoji-to-textarea synchronization, rules dialog/Escape, native no-JavaScript fallback, and one visible responsive header/main at mobile/tablet/desktop. No page errors were recorded. No real comment, vote, member or production content was created.
- All 12 public page/device samples retain HTTP status, title, canonical, JSON-LD, heading text, main links and overflow behavior. CSS verification compares 18 public/admin page/viewport combinations, including the new-post editor and member list: visible controls retain identical computed dimensions, fonts, colors, borders and padding. Deterministic provider responses avoid false screenshot differences from geolocation. Small screenshot pixel differences in some samples reflect asynchronous image reveal; see the saved comparison data. This is representative coverage, not an exhaustive visual audit of every route/state.
- The existing production origin, robots directives, sitemap implementation, metadata, structured data, URLs, forms, authentication, analytics and rendering architecture are retained. Nothing was deployed; the current running production source was not edited.

## Cache and delivery policy

| Resource | Current / intended policy | Status |
| --- | --- | --- |
| Personalized HTML, auth, admin, API, poll-bearing pages | `private, no-store` | Existing app behavior retained |
| Other dynamic HTML | `private, no-cache`, revalidate before reuse | Explicit local implementation added |
| Hashed `/_astro/` files | `public, max-age=31536000, immutable` | Already implemented by installed Node adapter |
| Locally served hashed `/media/` files | One year immutable; Cloudinary mapping redirects to CDN | Existing endpoint retained |
| Mutable `/tema/` CSS/JS, images, fonts | Live observed four-hour public cache with validators; keep versioned URLs when changing source | Inspected read-only; changed location script has a new query version |
| HTML/CSS/JS compression | Live Cloudflare responses show gzip and HTTP/2; standalone local Node does not compress | Verified headers only; proxy/CDN configuration unchanged |

Do not install the checked-in historical `nginx.conf`: it targets the retired subdomain. Any later proxy change requires inspecting the current primary-domain configuration and preserving security headers. Do not mark mutable named images/fonts immutable merely because they are static files. No broad HTML cache or speculative prefetch was introduced because visitor poll state, sessions, immediate CMS edits and expiring form tokens need deliberate cache separation/invalidation.

## Remaining prioritized work

1. **P0:** Establish production RUM/CrUX access for page-type field p75 LCP, CLS and INP. Validate the tested release on its real CDN path after an authorized deployment. Mobile origin-only lab LCP still exceeds 2.5s; this pass does not establish a field CWV pass.
2. **P0:** Reduce the remaining 254.9 KB of initial decoded CSS and 7–13 font requests. Separate public/admin utility generation only after verifying shared forms and portal styles, then evaluate Turkish-safe font subsets or a compatible variable font. Keep actual LCP eager/high; avoid adding competing preloads without a measured discovery problem.
3. **P1:** Move imported HTML/control decoration toward native server components. Middleware currently buffers the document, so response streaming cannot improve TTFB until that architectural constraint is addressed. Benchmark before undertaking this larger change.
4. **P1:** Inspect the live Nginx/Cloudflare cache and compression configuration when deployment work is authorized. Keep HTML session-safe and measure repeat-navigation transfer separately from cold-cache transfer. Reconcile stale deployment templates; do not change architecture during that cleanup.
5. **P2:** Wire the supplied regression command into the eventual repository CI and collect multiple comparable samples or medians. Maintain current pagination. Consider targeted bandwidth-aware prefetch only after separating cacheable public navigation from visitor-specific responses.

## Comparable production-build results

One final cold-cache Lighthouse navigation per template/device; bytes include response headers and third-party images, without edge compression. KB below means decimal 1,000 bytes. Timings vary with network and local machine conditions; do not treat small changes as gains.

| Template / device | Performance score | LCP ms | Origin response ms | Transfer KB | Requests | CLS |
| --- | --- | --- | --- | --- | --- | --- |
| home / mobile | 62 → 63 | 7205 → 6986 | 98 → 81 | 1754 → 1737 | 47 → 47 | 0.00011 → 0.00009 |
| home / desktop | 95 → 95 | 1309 → 1328 | 86 → 81 | 1353 → 1335 | 60 → 60 | 0.00022 → 0.00022 |
| article / mobile | 61 → 62 | 10155 → 7512 | 76 → 73 | 1683 → 1188 | 101 → 44 | 0.00543 → 0.00543 |
| article / desktop | 89 → 94 | 1808 → 1395 | 77 → 73 | 1705 → 1207 | 105 → 47 | 0.00034 → 0.00034 |
| archive / mobile | 64 → 63 | 6911 → 6831 | 84 → 85 | 1627 → 1611 | 44 → 44 | 0.00045 → 0.00045 |
| archive / desktop | 95 → 95 | 1267 → 1312 | 86 → 81 | 1217 → 1200 | 53 → 53 | 0.00022 → 0.00013 |

The article drops decoded initial JavaScript from **432,795 to 43,107 bytes (90.0%)**. Browser Resource Timing, including same-origin response headers, separately records **441,795 to 45,807 bytes** for initial article scripts. Article mobile total transfer falls **29.4%**, with 57 fewer initial requests. Those editor/emoji requests are deferred until needed, not removed from the feature. The small shared loader adds about 0.5 KB of decoded JavaScript to other public templates. The common CSS reduction applies to all templates.

Mobile article lab LCP changes from 10.155s to 7.512s, and desktop article from 1.808s to 1.395s. Home/archive timing and score movements are small or mixed; no general page-load gain is established for them. Mobile LCP remains above target, and CLS is essentially unchanged. TBT was already near zero (article mobile 1.5ms before, 0ms after; other samples 0ms). No field INP or p75 CWV claim is made.

Accessibility/SEO scores were also captured: compare raw reports alongside the browser metadata checks. These checks do not constitute a comprehensive accessibility certification.

## Reproducing checks

From `astro-cms`, build with a separate `DATA_DIR`, `SITE_ENV=production`, and `PUBLIC_SITE_URL=https://arenaturka.com`, then start the standalone output with `HOST=127.0.0.1 PORT=44321`. Never point performance tests at a writable production database. The provided measurement harness at `../artifacts/astro-performance-20261019/measure.mjs` uses this port, the installed Mac Chrome, isolated Lighthouse dependencies, and bundled Playwright. It records six Lighthouse reports and twelve browser samples per phase. `verify.mjs` exercises the affected features. `verify-css.mjs` compares the CSS candidate on port 44323 with the prior stylesheet on 44321; its recorded comparison predates replacing the root build.

Run `npm run performance:check -- ../artifacts/astro-performance-20261019/after` to validate the saved results, or add `--strict-cwv` to treat outstanding mobile lab LCP as a failure. The baseline directory is immutable evidence from the original source; recreating it requires rebuilding that source snapshot with the same dependencies and matching original source-scanning inputs. Running the current source with a different phase name does not recreate the baseline.
