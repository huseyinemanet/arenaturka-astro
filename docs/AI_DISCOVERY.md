# AI discovery operations

Implemented locally on 2026-10-27. Nothing in this document authorizes a release or an edge-policy change. Evidence and limitations: [report](AI_SEO_REPORT_20261027.md), [compact verification](verification/geo-20261027.json).

## Edge denetimi düzeltmesi

Cloudflare yönetimli metin ile origin dosyası normal erişimde birleşiyor. Varsayılan Python kimliğinin fallback yanıtını bütün crawler'lara genellemeyin. Açıklayıcı kimlik ve ayrı kontrol matrisi için `python3 scripts/audit-robots.py --json`; [kanıt ve güvenlik sınırları](CLOUDFLARE_ROBOTS_20261027.md). Uygulama deploy'u veya WAF istisnası gerekmedi; varsayılan Python fallback'i değiştirilmedi.

## Public interfaces

- Existing robots, canonical and sitemap URLs remain. Origin robots mirrors the observed edge publisher exclusions and Content-Signal while retaining private paths and Sitemap. Historical tokens are preserved policy, not claims that those names are active bots. Do not remove an exclusion merely because its operator is unverified.
- `/rss.xml`: latest 50 published posts, plain escaped summaries, real authors/publication dates, stable ID plus creation timestamp, canonical links. `/llms.txt`: populated public categories (maximum 100) and fixed public resources; experimental discovery only. Both have SHA-256 ETags, weak/list conditional matching and five-minute public cache. Private authenticated middleware responses remain no-store. No Markdown endpoint.
- Sitemap sections paginate at 5,000 entries. Existing names identify the first page; subsequent names are `/sitemap-topics-2.xml` etc. Root index enumerates all pages. Noindex paths/drafts are excluded. `discovery_modified` captures real content changes without advancing on timestamp-only/no-op writes; existing timestamps are adopted without rewriting any existing row. Images/content edits count as content changes, maintenance does not.
- Article schema receives the already loaded article. Only explicit editorial category names map to NewsArticle/Article; legacy source records and ambiguous game categories retain BlogPosting. No inferred QAPage, acceptedAnswer, human experience, provenance or synthetic replies. Public rendering and schema use the same tracked modification time. Comment pages keep existing self canonicals and mainEntityOfPage points to the root article.

## IndexNow (off by default)

Ownership key is public, not a credential. Enable only after reviewing the report, key visibility and edge access. No key is generated, no real notification is sent by this work.

Both switches are required: runtime `INDEXNOW_ENABLED=1` with `INDEXNOW_KEY` (8–128 alphanumeric/dash characters), and settings row `indexnow_enabled=1`. The settings flag controls trigger capture; runtime flag/key/production SEO control network delivery. There is no new public mutation API. Configure settings through a reviewed administrative operation, not a production schema edit. Supervisor passes only these two added values to the existing content worker. Production Compose reads these values from the optional, untracked .indexnow.env file. Keep the worker disabled until the public key route has been verified.

The web serves `/indexnow-key.txt` only when the runtime switch/key and production indexing configuration are valid. Sender's keyLocation uses that exact URL; its other URL is fixed to `https://api.indexnow.org/indexnow`. Incoming Host headers cannot choose destinations. Do not use Google Indexing API for these posts.

Migration 0017 is additive and checksum registered, with reader compatibility floor 15. It does not backfill notifications. Insert/publish, meaningful edits, unpublish, slug replacement and removal enqueue public paths in the same SQLite transaction. A rollback removes its notifications. A renamed draft's new slug is not queued. Both posts and public CMS pages participate.

The outbox deduplicates by path, caps at 10,000 rows and increments `indexnow_worker.dropped` when a new path cannot be captured. Publication never waits for network and queue saturation does not reject publication. Operators must monitor dropped/pending/failed counts; reconcile dropped URLs after capacity recovers. Old done/failed entries are deleted in chunks of 100 after seven days when enabled. Pending state is retained. No raw IP, referrer, message body, key, provider error body or query string is logged.

One durable lease serializes delivery, at most 100 URLs per minute, five-second network timeout and 15-second lease. Retries persist, use exponential backoff and capped Retry-After (seconds or HTTP date). 200/202 mean receipt, not indexing. The outbox records the exact response as http-200 or http-202. 400/403/422 and eight attempts stop a path; changed content resets its pending generation. A concurrent edit is never acknowledged by an older request. A crash after provider receipt can duplicate a submission, as expected for at-least-once delivery.

After configuration is repaired, review failed entries before a bounded reset to pending; use the existing controlled maintenance transaction, not a new public endpoint. Pending work survives restart and rollback to an older image; older workers leave this outbox alone. Previous-image compatibility must still pass the real release gate.

## Verification

`npm run verify:release` and `python3 -m unittest discover -s deploy -p 'test_*.py'` are mandatory. `node scripts/benchmark-seo.mjs` always creates/removes isolated synthetic data. For full HTTP checks, `node scripts/seed-discovery-fixture.mjs` creates and prints a new disposable DATA_DIR with 50 test articles and 31 test comments; it ignores any caller DATA_DIR. Start the freshly built standalone server on a free loopback port with that directory, production SEO origin, and IndexNow disabled. Run `node scripts/check-discovery-http.mjs http://127.0.0.1:PORT`. Stop only the owned server and delete only that returned disposable directory afterwards.

Do not replace another dev server or its database. Do not use production recipients, credentials, mutation endpoints or fault injection. No tests contact IndexNow: mocks cover transport behavior.
