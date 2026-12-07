# SEO rule-by-rule review — 7 December 2026

Reviewed all 89 warning/failure rule IDs (127 message groups) in the 92/100, 50-page SEOmator 8.0.1 report. The complete rationale table is in the external task report, arenaturka-2026-12-07-rule-review/TUM-UYARILAR.md.

Safe changes:
- Declare canonical page/article @id values and consistent Person identifiers shared between article authors and actual profiles. Link WebSite/page publishers to the existing Organization and add its real contact-page URL. No fabricated address, credentials or social profiles.
- Prefer editorial category/tag descriptions; otherwise describe the actual archive type. Preserve the page-number suffix even after shortening long metadata. Stored content, URLs and visible editorial copy stay intact.
- Preconnect to GTM only inside the existing enabled/immediate Analytics branch. Deferred tracking, excluded routes and event ordering remain unchanged.

Not changed: consent/AI-bot/security policy, OAuth redirects, noindex transaction pages, existing usernames/slugs, visual template or third-party tracking integrity. Static guesses about image formats, mobile overflow, decorative dimensions and Turkish footer links are not treated as confirmed defects. Google retired the sitelinks searchbox in November 2024, so SearchAction was not added for a score.

Validation before commit: 731 application tests, 97 Python deployment/recovery tests, Astro typecheck and production build passed. Tests assert consistent author/profile IDs, publisher references, genuine contact URL, editorial description preference and pagination under truncation.

Publish only through the authorized manual GitHub workflow and server release.py. Record fresh live HTML, rendered-page regression evidence and the same 50-page static audit after publication; preserve current/previous runtime images and persistent data.
