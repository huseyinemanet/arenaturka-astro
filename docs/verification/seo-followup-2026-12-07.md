# SEO follow-up — 7 December 2026

The live 50-page static audit scored 91/100. The external analytics bootstrap blocked HTML parsing; metadata repeated between the game directory, information pages and automotive section/category.

- Defer the bootstrap in document order before the existing deferred event script. Keep GA property, route exclusions, immediate/deferred tracking options and event payloads unchanged.
- Derive information-page descriptions from the first meaningful content paragraph, excluding policy dates. Stored CMS content remains unchanged.
- Give the game directory its own description; distinguish the broader automotive section metadata from its category and include archive page numbers in descriptions.
- Add explicit column scopes only to missing headers in the privacy/cookie table heads; preserve surrounding HTML and explicit scopes.

Validation before commit: 730 application tests passed; Astro check reported 0 errors/0 warnings; production build and canonical manifest passed; 97 Python deployment/recovery tests passed. Analytics tests cover configuration-before-event ordering in both tracking modes. Metadata/table tests cover date exclusion, entity decoding, pagination and markup preservation.

Publication must use the manually dispatched GitHub release workflow and the server release.py gates. Post-release audit, browser metrics and mobile checks will be recorded outside the source tree in the concise SEO report. No stored content, schema, private environment or account workflow changes.
