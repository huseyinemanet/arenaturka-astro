# ArenaTurka Astro CMS refactoring assessment

Assessment date: 20 October 2026. Paths in this document are relative to `astro-cms/`, unless stated otherwise. Line references identify the assessed checkout and must be refreshed before implementation.

## 1. Deliverable, scope and verified baseline

Current status: stages 0–5 were implemented and deployed on 20 October 2026; stages 6–7 remain pending. The initial assessment and stage-specific completion records below are historical evidence. Current Git, release gates and background-worker operations are defined in AGENTS.md, OPERATIONS.md and docs/BACKGROUND_JOBS.md. Production was subsequently updated; initial read-only statements apply only to the assessment checkpoint.

Preserve all existing routes, content rendering, visual appearance, interaction patterns, accessibility, security protections and verified performance improvements. Keep all application routes SSR. Do not introduce a generic architecture, prerender routes, deploy, migrate schemas, redesign cache policies, replace fonts or upgrade runtime dependencies as part of this initial audit.

### Evidence and checks

Use [PERFORMANCE.md](PERFORMANCE.md) and `../artifacts/astro-performance-20261019/{baseline,after}` as immutable baseline evidence. Relevant artifacts include `after/typecheck.log`, `after/typecheck-comparison.json`, `baseline/preexisting-test-failure.log`, `after/tests.log`, `after/browser.json`, `after/interactions.json`, `after/css-validation.json`, `after/visual-comparison.json` and the six Lighthouse reports.

The following checks were rerun during the assessment preceding this document:

| Check | Observed result | Interpretation |
| --- | --- | --- |
| `npm test` | 230 pass, one failure, 231 total | The delete-content redirect expectation remains the pre-existing failure. |
| Scoped isolated Astro check | 121 errors across 268 files; 163 hints | Comparison of normalized file/line/column/code/message multisets with the saved audit found zero added and zero removed errors. |
| `npm run performance:check -- ../artifacts/astro-performance-20261019/after` | All six saved reports pass transfer, JavaScript, CSS, request-count and CLS budgets | This validates saved evidence, not a fresh browser measurement. Mobile lab LCP remains above target. |

No fresh build or browser performance measurement was performed during this assessment. Existing build, interaction and visual results are attributed to the performance audit, not presented as newly verified behavior.

At the initial assessment, the project had no configured typecheck script. Stage 1 added `npm run typecheck`; the command below retains the original isolated audit reproduction. The audit tooling is isolated under `../artifacts/astro-performance-20261019/tools/`: `@astrojs/check` 0.9.11 and TypeScript 6.0.3. The scoped configuration is `../artifacts/astro-performance-20261019/after/tsconfig.json`. Reproduce its diagnostics from `astro-cms/` with:

```sh
node ../artifacts/astro-performance-20261019/tools/node_modules/@astrojs/check/bin/astro-check.js --root . --tsconfig ../artifacts/astro-performance-20261019/after/tsconfig.json
npm test
npm run performance:check -- ../artifacts/astro-performance-20261019/after
```

Preserve the performance audit's implemented improvements: deferred comment enhancements and caret/focus transfer; classic script `defer` order; footer visibility loading and session cache; Tailwind `source(none)` with explicit source scanning; indexed media URL lookups; the no-active-poll parse shortcut; existing image priorities, responsive sources and private cache policies.

The application is now a Git checkout at `astro-cms`, tracking the private canonical origin `https://github.com/huseyinemanet/arenaturka-astro.git`. Before application changes, fetch origin, inspect the working tree, preserve concurrent changes and use Git commits plus an isolated test baseline. Do not overwrite historical evidence or recreate a baseline by assigning that label to the current implementation. Use an isolated database: imports of application database services can execute initialization writes.

## 2. Establish a trustworthy diagnostic baseline

### Diagnostic inventory

| Group | Errors | Proposed resolution |
| --- | ---: | --- |
| Missing Node module typings | 66 | Add explicit development typings compatible with production Node 24. |
| Missing Node globals | 2 | Resolve through the same Node typing configuration. |
| Session locals | 23 | Declare nullable admin/member session contracts; type middleware and endpoint contexts. |
| HTML parser nodes | 14 | Narrow elements and parent nodes in the adapter and its tests. |
| Settings submission result | 7 | Declare the actual success/error contract instead of inferring `{}`. |
| Other contracts | 9 | Resolve individually against implementation and installed dependency declarations. |
| **Total** | **121** | Account for each removed diagnostic. |

First reproduce the isolated checker's existing versions, then add a reproducible project typecheck command and lockfile entries. Explicitly include application sources, scripts and Astro declarations; exclude dependencies and historical build directories. Retain the present non-strict configuration initially. Development tooling additions are distinct from upgrading runtime dependencies.

Specific contracts requiring attention:

- `src/components/SoftwareUpdates.tsx:14` uses `sortingFn`; installed TanStack 9.3.1 declarations expose `sortFn` in `node_modules/@tanstack/table-core/dist/features/row-sorting/rowSortingFeature.types.d.ts`. Characterize ascending/descending behavior before correcting it. If the correction changes observed behavior, record it as a separate bug fix.
- `src/lib/media.mjs:8` already accepts `hash` and `mime`; inference from the default options object omits them. Declare its options contract while preserving upload signing, MIME handling, fetch injection and environment injection.
- `src/lib/icons.mjs:4` already supports `title` and additional attributes. Type the existing interface and retain SVG attribute validation and escaping.
- `src/lib/error-log.mjs:12` tolerates absent actor information at runtime. Model that optionality without inventing identities or weakening redaction.
- `src/lib/poll-editor.ts:23` writes a boolean to `hidden`, then reads a DOM property typed as `string | boolean`. Derive one local boolean for both assignments, preserving current duration-field behavior.
- Narrow poll vote success/error results in `src/pages/api/polls/[id]/vote.ts:10`; declare settings submission results in `src/pages/admin/ayarlar/[...tab].astro:7–12`; explicitly convert the error-log status filter at its boundary in `src/pages/admin/hata-kaydi.astro:15`.
- Declare `App.Locals` from the actual session shapes supplied by `src/lib/member-auth.mjs` and middleware. Preserve member-derived administration and legacy admin sessions, including null states and CSRF fields. Do not claim every request is authenticated merely to satisfy the checker.

Do not suppress diagnostics with broad casts, disable checking, remove supported options or introduce global strictness as part of baseline repair. The current 163 hints are a separate inventory; clearing hints is not a prerequisite for meaningful behavior-preserving refactoring.

### Delete-route mismatch

`scripts/delete-content.test.ts:36` expects `/admin/yazilar`, while the endpoint returns `/admin/haberler`. `src/pages/admin/[section].astro:29` explicitly redirects the former to the latter with the query string preserved; `src/layouts/Admin.astro` uses `/admin/haberler` in navigation.

Add route characterization for the legacy redirect and canonical listing, then correct the stale expectation. Preserve every dependent-record deletion, rollback, CSRF, confirmation and shared-asset assertion. Do not modify the application's destination merely to make the test green.

**Acceptance:** zero checker errors; the complete suite passes after the justified expectation correction; all diagnostic removals are accounted for by group. Any demonstrated runtime bug receives an explicit behavior-change decision rather than being concealed as typing cleanup.

## 3. Rendering, parsing and dependency map

### HTML transformation lifecycle

| Boundary | Current work | Migration assessment |
| --- | --- | --- |
| `src/lib/theme.mjs:22` → `src/lib/markup.mjs:8` | Parses and serializes 75 imported template parts at module initialization. Repairs semantics, dates, author links and load-more markup. | Replace as individual native templates become equivalent. This is initialization work, not 75 parses per request. |
| `src/lib/theme.mjs:35–60` | Combines data with three viewport templates, performs image-tag regex transformations and builds HTML strings. | Native cards, chrome and composition can eliminate intermediate variants. Preserve existing classes and responsive structures initially. |
| `src/lib/markup.mjs:37–77` | Parses assembled variants, retains one content tree, extracts responsive chrome, repairs landmarks/headings and rewrites SVG/ARIA IDs. Helper fragments are also parsed. | High-risk migration. Native composition must reproduce these guarantees before removal. |
| `src/lib/content.mjs:7–51` | Parses article HTML, normalizes paragraphs/headings and removes recognized trailing taxonomy blocks; serializes fragments. | Retain as a bounded rich-content transformation. Native components do not replace these content semantics. |
| `src/lib/comment-emojis.mjs:8–17` | Parses each comment fragment and substitutes text emojis while preserving links/code. | Retain initially behind a comment-content contract. |
| `src/lib/admin-chrome.mjs:9–18` | Builds public variants, consolidates them, parses again, serializes, then splits around a content marker. | Replace with the same native shell and an Astro slot. |
| `src/lib/poll-sidebar.mjs:6–22` | Queries active polls; parses the page only when polls exist; inserts a parsed fragment and serializes the document. | Replace with an explicit sidebar slot and request-specific poll data. Preserve visitor cookies, JSON escaping and private caching. |
| `src/layouts/Site.astro:17–44` | Resolves metadata, polls and navigation; discovers required scripts using HTML substring checks. | Replace substring checks with explicit capabilities after callers migrate. |
| `src/layouts/BaseLayout.astro:14–27` | Queries member profile and injects session-specific header hosts through regex replacement. | Render hosts directly in native responsive chrome. Preserve member-menu hydration and logout CSRF. |
| `src/middleware.ts:29–38` → `src/lib/ui-controls.tsx:35–67` | Buffers every non-HEAD HTML response; parses it; decorates controls, images and links; annotates admin fields; serializes it. Removes stale Content-Length and ETag. | Remove last, after all producers satisfy these contracts, including HTML error responses. |
| `src/lib/ui-controls.tsx:17–24,58` | Renders React primitives to static HTML and parses their attributes. Most skeletons are cached; native select shells are built per select. | Share framework-neutral primitive definitions with React and Astro controls. |
| `src/lib/admin-field-markup.mjs:7–25` | Mutates the middleware document tree; parses small label/required-marker fragments; generates unique IDs and accessibility associations. | Move responsibility into explicit admin field components before removing the adapter. |
| `src/lib/media-propagation.mjs:21–48` | Parses stored content during metadata updates, then applies offset patches without wholesale serialization. | Keep separate from response rendering. Preserve transactional and byte-preservation behavior. |
| `src/lib/core.mjs:6–14` | Sanitizes saved HTML and extracts plain text through sanitize-html. | Preserve security and content boundaries. Component rendering is not a sanitizer replacement. |
| `src/components/SharedEmpty.tsx:17` | Produces server-only React static markup for empty-state fragments. | An Astro equivalent is possible, but this alone does not remove a document parse or establish a material performance gain. |

Typical current full-document passes, excluding fragment parsing and sanitization:

- Public page: variant consolidation, optional poll injection, final middleware decoration.
- Article: the public passes plus article and per-comment fragment transformations.
- Management page: variant consolidation, management-frame parsing, final middleware decoration.

`src/lib/images.mjs:15–33` scans image tags with regex rather than a document parser. It applies srcset, sizes, loading and fetch priority; it can wrap images for non-shared variants. `theme.mjs:75` deliberately passes `variant: 'shared'`. Preserve the separate header-slide deferred attributes at `images.mjs:36–42` and the incremental-feed endpoint's image behavior.

Removing middleware buffering alone will not establish streaming: upstream renderers still construct complete strings. Measure render CPU, allocation and first-byte behavior independently before claiming improvements.

### Data access and dependency boundaries

- `src/lib/theme.mjs` combines SQL, presentation, media resolution, settings, tokens, member ranks and template adaptation. Rendering depends on database services instead of receiving a prepared model. Its 81 lines contain roughly 14.8 KB of code; line count understates its responsibility and review complexity.
- `src/lib/public-routes.mjs:67–118` combines route resolution, SQL, pagination and HTML rendering. The catch-all additionally checks visibility before `ArticlePage.astro` or `InfoPage.astro` fetches content again. Separate route resolution, authorization/visibility and page loading while preserving route precedence and out-of-range behavior.
- `src/pages/api/manage.ts` combines action dispatch, authorization, domain operations, uploads, transactions and negotiated responses. `src/pages/admin/[section].astro` combines multiple list models and views. Extract along existing domain boundaries; keep the endpoint, section URLs and current response negotiation.
- `src/lib/db.mjs:5–61`, `src/lib/pages.mjs:7–18` and `src/lib/polls.mjs:5–13` perform schema or initialization writes on import. Importing these services can mutate the configured database. Use isolated test data; defer changing initialization ownership to a separately characterized task with no schema changes in this audit.
- Public rendering imports `media-propagation.mjs`, which imports asset identity from `delete-media.mjs`; that module imports page initialization. Move pure asset identity into an independent utility before separating read/write services.
- Theme rendering performs game/cheat queries even for informational or management frames and repeats footer-page reads across variants. Measure counts before eliminating work. Do not introduce process-wide content/session caches that would delay CMS edits or leak request state.
- `mediaMetadataForUrl()` retains a full-library fallback for normalized aliases. Existing indexes accelerate exact matches, not that fallback. Preserve alias semantics, duplicate-row precedence and metadata propagation before changing lookup strategy.
- `src/lib/media-cache.mjs` holds shared original-media mappings and `maintenance-service.mjs:5–6` clears them. Preserve invalidation ownership when moving media reads.

Keep SQL ordering, pagination, preview rules, sessions and immediate CMS-edit visibility. Do not replace SQLite or introduce a generic repository abstraction without a concrete need.

## 4. Ordered refactoring work

Complexity estimates are focused engineer-days including verification, not delivery commitments. Stages 0–5 are complete and deployed as recorded below; stages 6–7 remain future tasks. Priorities reflect maintainability, risk reduction and verified impact, not formatting preferences.

| Order | Work and dependency | Risk / complexity | Acceptance |
| --- | --- | --- | --- |
| 0 | Capture source manifest, route/state fixtures, diagnostic ledger and current performance evidence. | Low / 1–2 days | Reproducible isolated baseline; production data untouched. |
| 1 | Repair diagnostic contracts and the stale delete-route expectation. Depends on 0. | Low–medium / 2–3 days | Zero errors; complete suite passes; route and sorting behavior characterized. |
| 2 | Extract pure asset identity and shared control definitions; define render/view-model contracts. Depends on 1. | Medium / 2–4 days | Browser modules cannot transitively import database, filesystem, crypto or server renderers. React/Astro primitive output agrees. |
| 3 | Separate public route queries from rendering; extract management action handlers and section data loaders. Depends on 2. | Medium / 3–5 days | Same SQL semantics, transactions, responses, redirects and authorization. Measured query counts do not increase. |
| 4 | Migrate shared chrome and management frame to Astro components/slots, then cards, article scaffolding and forms. Depends on 2–3. | High / 5–9 days | One content tree; equivalent responsive chrome; unique IDs; unchanged form payloads and visual checks. Legacy output remains available for comparison until each producer passes. |
| 5 | Replace poll insertion and control decoration at producers; remove middleware buffering only after coverage is complete. Depends on 4. | High / 3–6 days | No response-wide compatibility pass; security/cache headers preserved; fragment endpoints and HTML error responses remain equivalent. |
| 6 | Separate CSS generation and consolidate verified obsolete rules. Depends on component inventory and visual fixtures. | Medium–high / 2–4 days | Smaller measured public CSS; unchanged public/admin/portal appearance and interaction states. |
| 7 | Remove proven unused imports/exports and assess remaining dependency ownership. | Low / 0.5–1 day | No lost scripts, generated assets, compatibility routes or behavior. |

Stop at a failed stage gate and retain the comparison implementation until the failure is resolved. Do not combine baseline typing, HTML infrastructure replacement and CSS cascade changes into one unreviewable patch.

### Interfaces, component contracts and React responsibilities

Introduce typed page data and explicit capabilities such as comment-form, feed and video presence. Preserve endpoint wire formats and public URLs. Pass prepared request data into server components; keep token/cookie decisions request-local. Retain public fragment JSON responses from `src/pages/tema-servis/native-news.ts` and search responses from `src/pages/tema-servis/search.ts`.

Astro control primitives must preserve attributes, values, selected options, form ownership, constraints, data-slot markers, variant/size classes and JavaScript hooks. Share the existing `src/lib/control-variants.ts` button definitions; extract corresponding input/textarea/select definitions only where required for equivalence. Avoid maintaining independent React/Astro class replicas.

The current adapter preserves source attributes, removes inline control styles, skips hidden/data-slot controls and checkboxes/radios, wraps native selects and rebases internal links. Characterize that behavior before transferring ownership. Admin field components must explicitly supply unique IDs, label/help associations and required markers currently generated by `annotateAdminFields()`.

Retain React for interactive menus, dialogs, destructive confirmations, upload/tag/date controls, software sorting and clipboard state. Preserve the delayed comment editor's textarea fallback, content, focus and caret transfer. Public search, feed, polls and header animation retain their existing runtimes unless measurements justify a separate change. Do not replace immediate header/admin interaction with speculative delayed hydration.

Preserve portal hosting, keyboard/focus management, confirmation lifecycle and logout form ownership. `HeaderMemberMenu.tsx` targets the responsive header hosts; `RowActionGroup.tsx` coordinates menu closure, requestSubmit and shared confirmation focus. These behaviors are part of the contract, not incidental implementation details.

### CSS coupling, duplication and dead code

`src/components/SiteStyles.astro` loads `/tema/layout.css` and `/tema/site.css` for both public and management pages. `src/styles/ui.css` scans all application sources and supplies shared controls and portals; its admin-named toast styles also serve public polls. A simple directory-based public/admin split is unsafe.

`src/styles/admin.css` is 56,049 source bytes with successive overrides, shared-shell selectors and some unscoped rules. Consolidate using computed-style and portal coverage while preserving cascade order. Retain `source(none)` and explicit source scanning. Keep public member menus, rules dialogs, polls and toast styles in the shared set even if their implementation names suggest administration. Any utility split must include dynamically rendered controls and class-producing modules.

Template ownership is substantial: `src/lib/theme-templates.json` contains 453,580 bytes of imported presentation data. Retire parts only after their native replacements preserve responsive structure, selectors, SVG definitions and behavior. Do not delete inherited classes solely because their names are opaque.

Confirmed cleanup candidates include unused imports in middleware, theme, route, SEO and sitemap modules. No whole module is proven dead: apparent candidates have script, Astro script-tag or alias-import consumers. For example, `import-member-groups.mjs` is used by an import script, `loading.ts` by an Astro script tag, and `ui/separator.tsx` through an alias import. Do not delete dependencies on an incomplete import scan.

Preserve the currently unused `optimizePublicImages` variant parameter until callers and its compatibility contract migrate together. Repeated escape helpers, form feedback and media identity logic should be assessed by semantic equivalence, not mechanically consolidated: escaping contexts and transaction boundaries differ. Existing `control-variants`, `admin-result`, pagination and row-action helpers already provide useful shared contracts.

## 5. Characterization and acceptance gates

Define and capture these before changing HTML transformation infrastructure. Extend existing tests such as `seo-markup.test.mjs`, `admin-chrome.test.mjs`, `ui-controls.test.ts`, `shared-controls.test.ts`, `admin-field-markup.test.mjs`, content, images, comments, routes, media and deletion tests. Reuse the performance audit's `measure.mjs`, `verify.mjs` and `verify-css.mjs` where applicable; inspect their ports, fixture assumptions and write behavior first.

| Area | Required before/after checks |
| --- | --- |
| Routes and SEO | Home; archives; category/platform/tag/author/search pages; information pages; article/comment pagination; empty states; previews; legacy aliases; 404s. Compare statuses, redirects including queries/fragments, canonical, robots header/meta, JSON-LD, headings and sitemap output. |
| Content and markup | Turkish text/entities, tables/code, images/captions, video links, emojis and trailing hashtags. Assert one content tree, expected landmarks, unique SVG/ARIA IDs and valid label/control references. Compare parsed DOM and actual browser DOM to catch parser repair differences. |
| Forms and security | Successful payloads, submitter values, disabled/hidden state, native validation and HTML/JSON negotiation. Exercise session expiry, origin rejection, CSRF, signed comment tokens, honeypots, rate limits and rollback using isolated fixtures. Preserve destructive confirmation and recipient validation. |
| Sessions and polls | Anonymous/member/admin; comments open/closed/login-required; zero/one/multiple polls; voted/unvoted/expired polls. Check no cross-session leakage, cookie behavior and unchanged private cache policies. |
| Browser behavior | Search keyboard navigation; feed ordering; delayed editor initialization; text/focus/caret preservation; rules dialog/Escape; destructive-dialog focus restoration; uploads; filters; unsaved-navigation protection. Test JavaScript-disabled fallbacks where currently supported. |
| Visuals | Extend the audit's 18 public/admin combinations to changed components and portal states. Compare dimensions, typography, colors, spacing, focus, hover, disabled and invalid states. Include 810px and 1400px chrome boundaries, reduced motion and forced colors. |
| Performance | Retain six-report budgets and current deferred loading. Collect comparable repeated samples of render CPU, SQL count, HTML bytes, TTFB, memory and parse/serialize counts before claiming gains. Verify using a Node 24 container as well as identifying the local runtime. |

Freeze or normalize only explicitly volatile values, such as timestamps and signed tokens. Do not normalize away content, accessibility, forms, image priorities or metadata differences. Stabilize provider responses and motion for visual comparison while separately exercising actual interaction behavior.

Before each stage, save source identity, fixture identity, runtime versions and measurement settings in a new artifact directory. Compare the same routes, states, viewports and dataset. Report medians and variability for repeated timing samples. Treat query-workload gains separately from total response latency, saved-report validation separately from fresh measurements, and origin lab results separately from field Core Web Vitals. No field INP claim is supported by Lighthouse TBT.

**Completion conditions for future refactoring:** all existing tests pass; checker errors remain zero after baseline repair; route, security, content, form, accessibility and visual contracts pass; no verified performance improvement regresses; any claimed gain has new comparable evidence. Do not remove the compatibility renderer merely because native components compile.

Keep sanitizer/content transforms and media-update offset patches unless separate evidence supports replacement. Preserve all routes as SSR. Deployment and production verification require a separately authorized task and the current operational instructions.


## Stages 0 and 1 completion record

Implemented locally on 20 October 2026. No deployment, live data access, schema migration or HTML infrastructure replacement was performed.

Evidence: `../artifacts/astro-refactor-stage01-20261020/` contains the pre-change source snapshot and SHA-256 manifest (920 source/configuration/document files), runtime information, original diagnostic ledger, test/build logs, synthetic database fixture, route snapshots, sorting browser harness, before/after patch and final verification report. No environment files or application database were copied. Historical performance artifacts were hash-verified unchanged.

- Pinned development tooling: `@astrojs/check` 0.9.11, TypeScript 6.0.3, and `@types/node` 24.19.2. Runtime dependency versions are unchanged. Typecheck includes application sources, scripts and Astro declarations, excludes historical builds, and retains non-strict mode.
- Fixed all original 121 errors. Adding Node types also exposed SQLite scalar-union errors: the intermediate total was 186. Added explicit query projections and driver-boundary generic contracts rather than broad `any` casts or diagnostic suppression. SQL, schemas and transactions are unchanged.
- Declared optional/nullable session locals, settings results and existing upload/icon/error-record contracts. Added parser node guards, a local boolean for poll duration fields, vote-result narrowing and numeric error-log page parsing with the same existing fallback behavior.
- Replaced ignored TanStack `sortingFn` with supported `sortFn: 'auto'`, preserving the existing automatic mode rather than changing sorting policy. Actual browser clicks preserve initial order and identical ascending/descending order for 12 mixed-case, Turkish and numeric labels, with no page errors.
- Corrected the stale deletion expectation to `/admin/haberler` and added a native deletion 303 redirect test. All dependent-record, rollback, authorization and shared-asset assertions remain. An isolated production-build route harness characterizes `/admin/yazilar` redirect/query preservation and canonical listing behavior alongside public/member/admin states.

Final verification:

| Gate | Result |
| --- | --- |
| `npm run typecheck` | 0 errors, 0 warnings, 116 hints across 273 files. Hints are not hidden or promoted to a false clean-error claim. |
| Full test suite | 232 pass, 0 failures, 0 skipped, on Node 26.5.0 and Node 24.22.0. |
| Production builds | Pass on Node 26.5.0 and Node 24.22.0, using an isolated DATA_DIR. The npm prebuild icon generator was not needed or run. |
| Route/state characterization | 20 checks pass; normalized before/after responses match on both runtimes, including status, redirect, cache/robots headers, title and HTML. |
| Generated CSS | All seven emitted stylesheets match by bytes and SHA-256 across baseline, final Node 26 build and final Node 24 build. |
| Software sorting browser comparison | Initial, ascending and descending order match; no browser errors. |
| Saved performance budgets | Six historical post-improvement reports still pass; no new Lighthouse or field-performance claim. |

The HTML comparison normalizes signed comment tokens, hashed asset URLs and island UIDs derived from build module hashes. It preserves island prefixes, session props, content, accessibility attributes, forms, scripts, metadata and security/cache headers. Original route snapshots and raw diagnostic logs remain available alongside the normalized comparison.

Reproduce the integration checks against the saved synthetic fixture and an isolated local production build:

```sh
npm run typecheck
npm test
npm run test:routes -- http://127.0.0.1:44326 /absolute/path/to/new-route-results.json
npm run performance:check -- ../artifacts/astro-performance-20261019/after
```

`test:routes` rejects non-loopback hosts and expects the documented synthetic fixture (75 posts including one draft, 32 comments, fixture member/admin sessions). The fixture seed and build/server commands are documented in the artifact README. Do not point the harness at another database. Browser sorting checks use the saved esbuild/Playwright harness. Node 24 was verified directly; a Docker container and live production were not exercised. At the stage 1 checkpoint, later stages remained pending; the stage 2 record follows.


## Stage 2 completion record

Implemented locally on 20 October 2026. The baseline source snapshot, manifests and verification artifacts are in `../artifacts/astro-refactor-stage02-20261020/`. No deployment or production data access was performed.

### Extracted boundaries

- `src/lib/asset-identity.mjs` now owns the existing reference-key, HTML reference matching, Cloudinary URL validation, delivery URL and cover validation functions. Matching rules, aliases, query/hash handling and malformed-input behavior are unchanged. It imports only the entities decoder and performs no database or upload work.
- `src/lib/media-view.mjs` provides the existing pure API/picker projection as the shared `MediaItem` contract. Public read paths import this presenter and the pure identity rules directly. Upload signing remains in `media.mjs`; deletion transactions and usage checks remain in `delete-media.mjs`. Legacy modules re-export the same functions for compatibility. The deletion module still initializes pages before its usage guard reads them.
- Shared class definitions now live under `src/lib/control-primitives/`, one module per primitive, alongside the existing button definitions in `control-variants.ts`. React controls and seven new native Astro controls under `src/components/controls/` use those definitions. Nucleo select artwork comes from the existing original icon catalog. No production page adopts the new Astro controls yet.
- Definitions are imported directly by primitive. A combined module was experimentally found to load unrelated definitions in the admin listing's button chunk; separating the modules removed that eager payload. The final admin sample differs by only 44 decoded JavaScript bytes, with the same request count.
- `src/lib/render-models.ts` defines the existing layout/page props, page capabilities, raw article/comment inputs, escaped imported-template values, archive/route results, management frame and media DTO. Types are attached to current producers and consumers; they introduce no serialization, caching, query movement or new route behavior. The existing Site capability detection still uses the same HTML substring checks. Request-local article session data remains separate from explicitly selected island props.

The response-wide middleware adapter, control inference, HTML parse/serialize pipeline, sanitizers, imported templates, security checks, cache policies and deferred comment initialization remain in place. At the stage 2 checkpoint, stages 3–7 were not implemented.

### Native control contracts

`Button.astro` renders a native button by default or an anchor with `as="a"`, preserving variant, size and supplied attributes; it does not invent a new default button type. The React component retains its existing `asChild` behavior. Input and Label forward native attributes and use the same class definitions. Textarea accepts a text `value` or a default slot; it preserves leading newlines, including the extra newline required by HTML textarea parsing. NativeSelect retains its wrapper, icon, native options, form ownership and disabled/required states; its visual size is `default` or `sm`. NativeSelectOption and NativeSelectOptGroup preserve their registry slots and appearance. These components produce server markup without hydration.

No automatic admin-field labeling or ID generation was migrated: `annotateAdminFields()` still owns that responsibility in the existing adapter. Future adoption must preserve those associations before removing the adapter.

### Verification

| Gate | Final result |
| --- | --- |
| Typecheck | 0 errors, 0 warnings, 113 remaining hints across 292 files. |
| Full test suite | 238 pass, 0 failures, 0 skipped on Node 26.5.0 and Node 24.22.0. Six tests were added for asset purity/compatibility, control SSR parity and browser dependency boundaries. |
| Control equivalence | All 103 captured React/adapter samples are byte-identical to the pre-stage-2 implementation. Actual Astro compiler/Container renders match React across 90 control cases, including variants/sizes, values, leading newlines, native select state, form ownership, escaping and original SVG artwork. |
| Asset equivalence | 1,944 before/after comparisons across 216 input cases match, including identity, reference scanning, URL/cover validation and the public DTO. Pure-import tests create no database directory; legacy re-exports retain function identity. |
| Browser boundary | 50 entry points and 83 local modules pass the durable dependency guard. A complete browser bundle check traverses 1,630 inputs without Node-only modules or a server renderer. Type-only model imports are erased. |
| SSR build and routes | Final Node 24 production build passes. All 20 public/member/admin route-state snapshots match the fresh baseline, including normalized HTML, statuses, redirects, title, cache and robots headers. No application routes or prerender exports were added. |
| CSS | All seven emitted stylesheets match baseline bytes and SHA-256. |
| Fresh browser samples | No page errors. Home, article and member initial decoded JavaScript bytes and script-request counts are unchanged; the admin listing changes from 502,088 to 502,132 decoded bytes, retaining 43 script requests. The article remains at 43,107 initial decoded script bytes with deferred comment enhancements. |
| Historical performance gate | All six saved post-improvement Lighthouse reports still pass their regression budgets. This is saved-evidence validation, not a new Lighthouse or field CWV measurement. |

The HTML comparison retains the prior normalization policy: signed comment tokens, hashed asset URLs and derived island UIDs only. The native-control tests compare parsed markup, ignoring attribute order and outer formatting whitespace while retaining all classes, form/accessibility attributes, text and SVG geometry. Browser samples use the synthetic fixture, cold contexts, reduced motion and blocked off-origin requests; they establish equivalent application behavior and script loading for those samples, not user timing or field performance.

Reproduce core checks with `npm run typecheck`, `npm test` and `npm run test:routes -- <isolated-loopback-origin> <new-results-file>`. The artifact README documents the synthetic fixture, actual Astro rendering helper, differential asset/control harnesses and complete browser bundle check. The accepted final build is `after/dist-final/`; earlier candidate outputs are retained separately as diagnostic evidence. Node 24 was exercised directly; no Docker container or live production environment was tested. Dependencies and project configuration are unchanged in this stage.

## Stage 3 completion record

Implemented locally on 20 October 2026. Evidence and the pre-change source manifest are in `../artifacts/astro-refactor-stage03-20261020/`. At the stage 3 checkpoint, stages 0–3 were complete and stages 4–7 remained pending. No deployment or production database access occurred.

### Boundaries and dependency ownership

- `src/lib/public-archive-data.mjs:8` loads archive, author and tag-directory data into `PublicArchiveModel` in `render-models.ts`. `public-archive-render.mjs:10` owns the existing HTML composition. `public-routes.mjs` retains route resolution, legacy URL handling and the compatible `publicArchive()` facade used by SSR/fragment callers. The facade loads once, then renders. The renderer still calls the existing theme, whose chrome/media/settings queries remain intentionally in place for later stages; this does not claim a pure or streaming rendering pipeline.
- `src/lib/public-page-data.ts` owns home posts, legacy article lookup, article/comment/related-post reads and the catch-all visibility check. `index.astro`, `ArticlePage.astro` and `[...path].astro` use these functions. Visibility and preview decisions retain their original precedence, including the early catch-all query and subsequent full article read. The article component still checks visibility before discussion reads, and retains the related-post fallback and comment-page rejection order. No cache was added; CMS changes remain immediately visible.
- `src/lib/management-section-data.ts` loads the existing posts/comments/media/member sections, shared category counts, statistics, member levels, manual groups and member editing/transfer data. Pagination normalization and HTTP redirects remain in `[section].astro`. The archived-post count has a separate loader called after that redirect guard, preserving its previous query order and short circuit.
- `src/lib/management-data/` owns the page, poll and tag lists, dashboard projections, post/page editor projections, media usage and error-deletion boundary. Page/poll list loaders return redirect locations before reading rows or tabs. Existing domain services continue to load poll details, member groups, settings and health information; they were already outside page SQL. Templates, client scripts, form attributes and hydration directives remain unchanged.
- `src/pages/api/manage.ts` keeps `withAdminResult()`, form parsing, session/CSRF validation and the single request timestamp. It delegates to an explicit 35-action registry in `src/lib/management-actions/index.ts`. Nine handler modules own members/groups, taxonomy, polls, pages, media, deletions, content/moderation, logout and settings. Existing action bodies, error messages, consent checks, redirects, response negotiation, upload signing/recovery copies, cookie changes and transaction boundaries are preserved. Unknown and inherited object-property names retain the existing invalid-action response. Handler inputs are typed in `management-actions/types.ts`; browser entry points do not import these handlers.
- The unchanged Turkish number formatter moved to `src/lib/format.mjs`, with a compatibility re-export from `db.mjs`. Presentation formatting can now be imported without opening the database. Database schema initialization, drivers, SQL helpers and transaction services were otherwise unchanged.

This stage creates reviewable seams without replacing SQL with a generic repository layer or moving session objects into serialized page/island props. Direct callers of exported server handlers must remain behind the endpoint's authorization boundary; these exports are internal implementation modules, not new routes.

### Verification and acceptance

| Gate | Result |
| --- | --- |
| Baseline capture | 943 pre-change source/public/script/configuration/documentation files with SHA-256 manifest; all snapshot hashes rechecked. Synthetic fixture copied from stage 2 using a read-only SQLite source connection. |
| Typecheck | 0 errors, 0 warnings, 103 hints across 317 files. |
| Full suite | 244 passing tests, no failures/skips, on Node 26.5.0 and Node 24.22.0. Six boundary tests cover ordering/empty results, preview/comment pagination, immediate edit visibility, pagination query short circuits, all registered actions' session/CSRF guards and unknown-action negotiation. |
| Differential action coverage | 157 cases match status, all response headers/body, cookie changes, ordered SQL/parameters and database-state hashes. Includes every registered action with native/JSON responses, missing sessions/bad CSRF, unknown/prototype names, successful content/category/tag updates, moderation, archive/restore, permanent deletion and logout. Existing suite retains upload, dependent-record and transactional rollback coverage. |
| SSR/routes/data access | Node 24 production build passes. 55 public/admin/member route states match status, redirects, cache/robots headers, titles and normalized HTML. All 929 executed SQL calls match method, SQL text, parameter values and order. Counts do not increase. Added cases cover listing filters/empty results, member editing, tag search/editing, page/poll sorting and pagination redirects, dashboard, editor/new/missing records and error log. |
| Presentation/runtime | All 7 emitted stylesheets are byte-identical. Fresh Chrome samples have no page errors and identical initial script bytes/request counts: home 42,329/7; article 43,107/9; admin 502,132/43; member 439,972/27. Main landmarks, comment-form counts and overflow states match. Deferred article enhancement remains below 100 KB initial JavaScript. |
| Dependency boundary | 50 browser roots, 83 local modules, 1,630 complete bundled inputs; no Node-only imports or server renderer. |
| Historical performance evidence | All six saved post-improvement Lighthouse reports still pass transfer, JavaScript, CSS, request-count and CLS budgets. Outstanding mobile lab LCP remains attributed to the existing performance audit. No new Lighthouse, render CPU/TTFB/memory or field CWV improvement is claimed. |

The SSR harness fixes both `Date.now()` and zero-argument `new Date()` in the isolated test process. An initial dashboard comparison correctly caught its existing request-time timestamp; freezing both clock sources made that HTML match without removing time elements from comparison. HTML normalization remains limited to signed comment tokens, hashed asset URLs and island UIDs. SQL comparison normalizes only the generated request ID of otherwise identical error-log inserts. IDs, content, ordering, forms, accessibility and metadata are compared unchanged. Action comparisons fix the request timestamp and compare the complete resulting database state; they do not normalize application behavior.

Accepted build: `after/dist-accepted/`. Accepted route/action results: `baseline/{routes,actions}-accepted.json` and `after/{routes,actions}-accepted.json`. Earlier candidate logs are diagnostic evidence only. See the artifact README for reproduction, source manifests, patch and limitations. The HTML transformation infrastructure, middleware/adapter, CSS/templates, sanitizer/content transforms, dependency versions, project configuration and SSR route declarations remain unchanged. No schema migration, prerender conversion or deployment was performed. Docker and production were not exercised.

## Stage 4 completion record

Implemented locally on 20 October 2026. Stages 0–4 are complete for the primary SSR page producers; stages 5–7 remain pending. The immutable pre-change source, synthetic fixture, review patch and verification evidence are in `../artifacts/astro-refactor-stage04-20261020/`. Nothing was deployed and no production database was accessed.

### Native composition and ownership

- `src/components/native/NativePage.astro` composes native home, information and article frames with named slots for rows, prefixes, pagination, rich article content and comments. `HomeFrame.astro`, `AboutFrame.astro` and `ArticleFrame.astro` preserve the canonical single content tree, imported class names, responsive wrappers, landmarks, heading levels and SVG definitions. Their five shared chrome components (`SiteTopStrip`, `SiteHeader`, `SiteNavigation`, `SitePlatforms`, `SiteFooter`) are reused by home/information/management pages. Article chrome retains its distinct imported wrappers and identifiers through the corresponding `Article*` components. These are ordinary Astro source components, without new hydration or runtime template consolidation.
- `layouts/Management.astro` now renders the same about frame around an Astro content slot. The `.static-page`, `.management-native-content` and `.admin-surface` ancestors remain intact. Management pages no longer construct three string variants, consolidate them, parse the result again or split it around a marker. Existing admin forms, action controls, confirmation/toast islands and responsive management-menu behavior are retained.
- `LatestNews.astro`, `HeaderSearch.astro`, `HeaderArt.astro` and `FooterLinks.astro` own the dynamic chrome. Header member hosts render directly from `Astro.locals.member`; `BaseLayout.astro` bypasses its compatibility regex for native frames. The existing `HeaderMemberMenu client:load`, profile lookup, session-specific menu entries, logout CSRF and runtime script order remain unchanged. Search input/results IDs retain their original chrome suffix positions and associations.
- `PostCard.astro` renders row, featured, cheat and related cards; `GameCard.astro` and `CategoryDirectory.astro` render category cards. `LoadMore.astro` preserves its button, hooks and native next-page fallback. `postValues()` in `native-page-data.ts` reuses the established escaped projection and decodes it once before Astro performs text/attribute escaping, avoiding double escaping. `NativeChromeData`, `NativeFrameProps` and `NativeCardProps` define the new server boundaries in `render-models.ts`.
- `Comments.astro`, `CommentForm.astro`, `ArchivePage.astro`, `HeaderSearch.astro` and `MemberLogin.astro` own their native form scaffolding. Names, values, selected options, successful controls, readonly/required constraints, signed tokens, CSRF, honeypots, feedback regions and JavaScript hooks are preserved. Admin forms already written in Astro continue to use the existing primitives and adapter; no management endpoint/action behavior changed. React continues to own menus, dialogs, destructive confirmations, editor/emoji behavior, uploads and other interactive controls.
- Primary home, catch-all archives/errors, article/comment pages, information pages, category directory and login pages now compose these server components. The catch-all uses `loadPublicArchive()` and a native archive view, preserving titles, descriptions, canonical/robots/schema behavior, preview visibility, pagination and route statuses. All routes remain SSR.
- `native-page-data.ts` loads latest items and footer links once for the responsive chrome, avoids unused game/cheat queries in information/management frames, and avoids the unused cheat read on article pages. Article tags are read once for both rich-content normalization and native tag links. There is no cross-request page/view-model cache; CMS edits remain visible on subsequent requests.
- `PublicImage.astro` and `native-images.ts` emit the existing shared-viewport delivery URLs, srcsets, sizes, loading/decoding and image priority as attributes. The first optimizable image is chosen in canonical document order, including non-Cloudinary first images and rich prefixes. Already optimized images, including empty optimization markers, remain untouched. Rich stored HTML and comments continue to use the existing bounded content/emoji/image transformations. Sanitization and media-update offset patches are unchanged.

The structural markup was transcribed mechanically from the previously normalized templates, then verified against the frozen implementation. `transcribe-native-templates.mjs` lives in the artifact directory as migration provenance, not as an application build step or a second runtime source of truth. Its default mode only checks the transcription against frozen inputs; `--write` explicitly overwrites the initial structural scaffold. Maintain the native components directly going forward and do not regenerate over later work without reviewing the differences.

### Response timing and retained compatibility

`Site.astro` still buffers its rendered slot for the existing navigation and poll compatibility passes. Native callers declare whether their frame has a poll sidebar. An active native sidebar sets its original private/no-store header and visitor cookie **before** awaiting slot rendering, because Astro may begin the response during that await. The same prepared active-poll list is passed to `pollSidebarData()` to avoid a duplicate query. Information frames without a sidebar retain their prior cache/cookie behavior. This timing issue was detected by the differential poll-state tests and corrected; no cache policy was redesigned.

The final middleware control/image/link decoration, automatic admin-field annotation and optional poll parse/serialize pass remain active. This stage does not claim streaming. The old `nativePage()`, `publicArchive()` facade and `managementFrame()` remain available for differential/compatibility checks; primary pages no longer call the full-page legacy renderer. The load-more JSON endpoint retains its existing legacy row-fragment producer and wire format. Native card output is characterized against those fragments. Stage 5 must account for that producer before removing the global adapter. Legacy helper imports still initialize the imported template map once per module; this stage does not claim to remove that initialization cost.

### Acceptance evidence

| Gate | Result |
| --- | --- |
| Baseline | 968 source/public/script/configuration/documentation files captured with SHA-256 manifest. All frozen hashes rechecked. Only synthetic fixtures were used. |
| Types and tests | 0 checker errors, 0 warnings, 116 hints across 347 files. 253 tests pass with no failures/skips on Node 26.5.0 and Node 24.22.0. Nine new contract groups cover actual Astro frames/cards/forms, escaping, metadata/captions/tags, comments and member hosts, media roles/priority, category cards, IDs/ARIA references and Google/login states. |
| SSR/routes/SEO | Node 24 production build passes. 56 route states retain statuses, redirects, cache/robots headers and titles. 54 match the complete normalized DOM. Login and member-login differ only in Astro's inline stylesheet grouping; body/metadata DOM, ordered inline CSS text and ordered external stylesheet contents match, with browser style/geometry checks below. |
| Queries | 945 baseline statement executions become 689 across the same 56 cases. Every remaining SQL statement and parameter tuple is present in that request's baseline inventory; no route increases its count. Representative counts: home 16→12, article 29→23, management listing 22→16, information page 18→12, category directory 16→12. This is fixture query evidence, not a production latency claim. |
| Sessions/comments/polls | 14 differential states match DOM and headers: open/closed/expired/login-required comments; anonymous/member sessions; first-visit visitor-cookie attributes; zero/one/multiple polls; voted/unvoted visitors; expired poll exclusion; information pages without a poll target. Visitor-specific poll payloads remain distinct and private. |
| Responsive/accessibility | 28 browser states across 390, 809, 810, 1399 and 1400 px, plus forced colors for home/article/admin, have identical sampled geometry, typography, colors, spacing, borders, display states, overflow and IDs. All IDs are unique in those captures. Both builds use reduced motion. 56 full-page screenshots are retained: 25 pairs are pixel-identical; the other three have mean per-channel absolute differences below 0.023 on the 0–255 scale, with identical sampled styles/geometry. Earlier captures varied in different states, consistent with minor browser rasterization variation; universal pixel identity is not claimed. |
| Interactive/fallback behavior | Before/after browser checks match deferred comment text/focus/caret transfer, editor synchronization, rules-dialog Escape/focus return, search keyboard selection/Escape, JavaScript-disabled form payload/validation, destructive alert-dialog cancellation/focus return with no POST, and member menu/profile/logout form/CSRF with no admin entry for an ordinary member. |
| CSS/JavaScript/dependencies | All seven emitted CSS files and all 78 emitted client JavaScript files retain their bytes. Cold browser script bytes/requests remain home 42,329/7, article 43,107/9, admin 502,132/43 and member 439,972/27. No page errors. 50 browser roots, 83 local modules and 1,630 complete bundle inputs retain the browser/server boundary. No dependencies/configuration were changed. |
| Performance audit | All six historical Lighthouse regression budgets still pass. Deferred comment loading, native script order, footer visibility loading, narrowed Tailwind scanning, indexed media lookups and the no-active-poll parse shortcut are retained. No new Lighthouse, field CWV, CPU/TTFB/memory or streaming improvement is claimed. |

DOM comparisons preserve all content, attributes, classes, form/security fields, landmarks, metadata and identifiers. They normalize only volatile signed tokens, hashed asset URLs and derived island UIDs, plus attribute order, empty compiler comments and inter-element formatting whitespace. The two stylesheet-grouping exceptions are checked separately against complete ordered CSS content and real-browser computed styles; CSS rules are not discarded from verification. SQL inventory comparison normalizes only generated error-log request IDs. Node-only component contract renders omit Vite virtual CSS imports; the real production builds and browser comparisons verify CSS independently.

The accepted build is `after/dist/`. See the artifact README, `after/verification.json`, source manifests and `changes.patch` for reproduction and review. Stages 5–7, CSS separation, dependency cleanup, prerender conversion, schema changes and deployment were not performed. Docker and production were not exercised. Temporary test servers were stopped.

## Stage 5 completion, 20 October 2026

Stage 5 is implemented locally. No deployment, Docker operation, production database access, schema change or prerender conversion was performed. Evidence is in [`../artifacts/astro-refactor-stage05-20261020/README.md`](../artifacts/astro-refactor-stage05-20261020/README.md).

### Producers and remaining HTML boundaries

- `src/components/controls/Control.astro`, `src/lib/control-attributes.ts` and `src/lib/producer-attributes.ts` replace the response-wide control adapter at native producers. Public/admin forms, native chrome, cards, images, button-like links and pagination now supply their final attributes while rendering. Existing variants, sizes, parent-search behavior, select shells, native constraints, hidden fields, form ownership, hooks and inline-style removal remain characterized against the old adapter. `pagination.mjs` supplies link attributes directly; `SharedEmpty.tsx` shares the pure appearance definitions. No native control requires React static rendering followed by DOM parsing.
- `src/lib/admin-fields.ts`, `controls/FieldCaption.astro` and `controls/Required.astro` supply request-owned field identities, captions, help associations and required markers explicitly. Management forms do not buffer/parse their slots. Existing explicit IDs remain unchanged. Generated field IDs change by a checked bijection, with their label/ARIA relationships preserved. `RowActionGroup.tsx` owns the IDs of its hidden transfer selects in a separate React child, preserving the existing menu hook sequence. `MediaAttachmentCard.tsx` supplies image-loading attributes at its producer.
- `native/PollSidebar.astro` renders directly at the canonical sidebar positions in `HomeFrame.astro` and `ArticleFrame.astro`. `Site.astro` prepares typed request-local public poll models, visitor cookies and private caching before rendering children. Anonymous, member, voted/unvoted, one/multiple/expired and no-sidebar states remain equivalent; JSON still escapes `<`. The no-active-poll path does not parse a document.
- `Site.astro` and `BaseLayout.astro` render slots directly. Navigation attributes are supplied at link producers. Route owners supply explicit comment/feed/video capabilities, with `page-capabilities.ts` accounting for serialized class spelling. Article scaffolding and comment forms share one prepared availability result, avoiding duplicate settings reads.
- `src/middleware.ts` no longer imports `ui-controls`, reads HTML bodies or constructs replacement HTML responses. Origin/size checks, authentication, session isolation, robots/security headers and cache policy remain at their existing owners. Framework-generated accurate content lengths are retained because middleware no longer changes response bytes.
- `rich-fragment.ts` retains a bounded stored/generated-content normalization boundary for links and image-loading markers. Existing sanitization, article/comment semantic transforms and media offset patches remain. `ui-controls.tsx`, `admin-field-markup.mjs` and `poll-sidebar.mjs` remain as legacy/differential references, with no production route/layout/middleware imports. Theme helper imports still initialize the legacy template map once; this change does not claim to remove that module-initialization work.

### Complete rendering and error behavior

Removing middleware buffering exposed a demonstrated error-behavior regression: an asynchronously failing child produced HTTP 200 followed by a terminated stream, instead of the existing private, redacted, request-correlated HTTP 500. The pinned Node adapter supports `experimentalDisableStreaming`; `astro.config.mjs` enables it so Astro completes native rendering before headers are sent. The before/after delayed-failure fixtures now match HTTP status, private/no-store and noindex/nosniff headers, safe body and request-correlated redacted database records. No response-wide parse/serialize compatibility pass remains, but complete framework rendering remains intentional. Streaming, CPU, TTFB and memory gains are not claimed.

### Baseline and concurrent editor change

The immutable original snapshot contains 998 source/public/script/configuration/documentation files; every SHA-256 was rechecked. Baseline tests reproduce 253 passes. Fixtures are synthetic and isolated.

During implementation, a concurrent change replaced the post editor's excerpt disclosure with a visible excerpt field. The user explicitly requested preserving it. The original snapshot/build remain untouched. `comparison-source/` contains only that same editor change over the original baseline; `baseline/concurrent-editor-overlay.json` records its hashes and `concurrent-editor.patch` isolates it. All accepted stage 5 before/after comparisons use that comparison build. `changes.patch` contains stage 5 changes relative to it.

### Accepted checks

| Gate | Evidence/result |
|---|---|
| Tests and types | 259 tests pass with zero failures/skips on Node 26.5.0 and Node 24.22.0. Astro check: zero errors/warnings, 119 hints, 358 files. Node 24 production SSR build passes. |
| Routes, SEO and forms | 56 route states retain statuses, redirects, cache/robots headers, titles, complete content/body DOM, metadata, scripts and form attributes/payloads. Existing explicit IDs are frozen; generated IDs are compared through a bijection that preserves every reference. Raw HTML and route hashes are retained. |
| SQL | 689 executions before and after across the same 56 states. Each after SQL/method/parameter tuple is in the corresponding before multiset; generated error-log request IDs alone are normalized. No query-count increase. |
| HTTP/security | 31 paired cases cover GET/HEAD, authenticated/expired/anonymous requests, legacy/service fragments, origin/CSRF rejection, HTML/JSON comment errors and oversized request rejection. HEAD bodies remain empty and retained content lengths match actual bytes. Existing unresolved client-created references are recorded and compared, rather than silently repaired. |
| Conditional rendering | 17 matching comment/session/poll/video states, including visitor cookies/private headers, no-sidebar frames, vote state, expired polls and single-quoted/unquoted/encoded video classes. |
| Appearance | 48 responsive states with 96 full-page screenshots: the earlier public/admin/login/member matrix, editors, poll form, settings, media, tags and tag directory. Sampled geometry, typography, colors, spacing, borders, display and overflow match. Three additional live-poll navigation/fallback states have six component screenshots and matching DOM/computed styles. Pre-existing editor client-generated duplicate IDs are retained; no new duplicates were introduced. |
| Interactions | Deferred editor text/focus/caret transfer and synchronization; rules-dialog Escape/focus; search keyboard/Escape; no-JavaScript native validation and payloads; destructive-dialog cancel/Escape/focus without POST; member menu/profile/logout CSRF. Live poll previous/next navigation and JavaScript-disabled fallback also match. |
| CSS and dependencies | All seven emitted CSS files are byte-identical. Inline rules can be regrouped/reordered by Astro; the complete rule/declaration inventory is checked, all other DOM remains compared, and affected frames are covered in browsers. CSS sources/cascade rules were not edited. The browser graph has 50 roots, 84 local modules and 1,631 complete bundle inputs, with zero server/Node boundary violations. |
| JavaScript and performance | Cold initial scripts remain home 42,329 bytes/7 requests, article 43,107/9 and member 439,972/27; admin is 502,216/43, an 84-byte increase from explicit hidden-select identities. Deferred comment loading remains below 100 KB initially. All six historical Lighthouse budget reports still pass; no new Lighthouse/timing/field-CWV claim is made. |

Stylesheet buckets, generated ID renames and volatile tokens/asset URLs/island UIDs are accounted for separately; content, accessibility, security fields and metadata are not discarded from equivalence checks. The original performance audit remains immutable. Stages 6–7 remain pending. Task-owned test servers were stopped.


## Production deployment: 2026-10-20

After the user's explicit “Deploy!” authorization, stages 0–5 were deployed to https://arenaturka.com as `arenaturka-astro-web:refactor-stage05-20261020` (image `4e136bfba782`). The previous `post-excerpt-help-20261020` image is retained. Production data/private environment files and the concurrent visible-excerpt change were preserved. Linux Node 24.22.0 passed all 259 tests, Astro check and a clean SSR build. Separate copies of the same database passed 19 route/form/SEO comparisons, 21 HTTP/security comparisons and 16 responsive browser states. Production passed 16 HTTPS route/header/canonical/asset checks plus logged-in editor/menu, feed load-more and comment-rules Escape/focus checks. SQLite integrity and content counts were unchanged. Offsite backup verification and temporary-artifact cleanup completed. No new performance gain is claimed. See `../artifacts/astro-refactor-stage05-deploy-20261020/README.md` and `verification.json`. Stages 6–7 remain pending.
