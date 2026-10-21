# Media albums

Albums collect existing media records without moving/copying assets. `/admin/medya/albumler` manages ordered collections; the existing editor image picker offers an Albums tab for body insertion only. Covers retain their single-image picker. A saved album immediately affects future requests for every linked article/page. An already-open reader/lightbox retains its original list until reload.

Limits: name 1–150 characters, at most 200 distinct library images. The first image is the cover. Empty unused albums can be saved, but not embedded. Shared media alt/caption fields remain authoritative. Uploads are library operations; cancelling album changes does not undo successful uploads.

## Persistence and concurrency

Migration 0011 adds `media_albums`, ordered `media_album_items`, and `media_album_usage`. Album IDs are opaque random 128-bit identifiers and never reused by the application. Saves compare the version captured with the editor's fields in one SQLite read snapshot, inside the existing bounded database-admission transaction. A stale save returns 409 and keeps local input. Uploads/network work stay outside transactions.

HTML stores a reserved `arena-album arena-album-ref-<32 lowercase hex characters>` class marker and a six-image static gallery fallback. The previous sanitizer preserves this marker. Server-side HTML parsing replaces recognized blocks with trusted current album data; submitted preview children are never authoritative. Article body/version/timestamps are not rewritten by album updates. Historical article restore therefore shows current album membership, not historical membership. Existing independent galleries are unchanged.

Current usage and every retained content revision are indexed by SQLite triggers, including previous-image/direct SQL writes. Usage matching deliberately errs toward protection if a literal example contains an existing reserved identifier. Revision upserts remove the old version's usage before indexing the new version. Album deletion is blocked while any usage survives; removal from the current article can leave protection through the last 50 retained revisions. The UI identifies history-only usage. Permanent content deletion purges its revision usage with the existing history lifecycle.

Library deletion of an album member is blocked by both application checks and a database trigger/FK, including previous-image writes. Album removal never deletes library records or delivery files. Replacing memberships and metadata is one atomic transaction. A used album cannot be saved empty.

## Rendering and accessibility

Current album headers/members are read in a single read snapshot using batched queries. Public rendering emits six thumbnails at most and an inert escaped template holding the full ordered URL/alt/caption list. It does not emit 200 image elements. Existing image transforms skip these already sized thumbnails. JavaScript enhances normal image links with a native modal dialog; without JavaScript the links still open full images.

The modal supports arrows, wraparound, visible navigation, swipe, downward dismissal, Escape, backdrop dismissal, load errors/retry, focus return, document scroll locking and reduced motion. Only the active image and its neighbours are requested. Separate blocks keep separate lightbox lists. On image-only rollback the stored static fallback remains visible; dynamic album features resume when the new image returns.

## Validation and release

`npm run verify:release` includes album model/HTTP/parser/transaction tests and all existing gates. `python3 -m unittest discover -s deploy -p 'test_*.py'` validates release controls. `release.py` additionally runs actual candidate HTTP album creation/update/conflicts/deletion protection/public resolution, then real previous-image article saves and static-fallback/reference/usage checks on the same disposable upgraded database. The named gate is `media-albums-and-previous-image`; failure must block the production switch.

Release only from reviewed, committed/pushed Git source through `python3 /opt/arenaturka-astro/deploy/release.py`. Keep persistent data, private env and current/previous verified images. Passing local tests is not evidence that the actual previous-image runtime gate has run.

Optional browser acceptance: after a production build, run `node scripts/browser/albums.mjs` with Playwright installed, or set `PLAYWRIGHT_MODULE` to its installed module and optionally `BROWSER_EXECUTABLE` to Chrome. The script seeds a disposable database, starts its own loopback runtime, intercepts all canonical-origin requests to that runtime, and never writes to production. It checks middle insertion without text loss, native undo/redo, block movement/removal, source-mode roundtrip, two linked articles, image retry, focus/keyboard controls and mobile swipe/dismissal. `ALBUM_QA_OUTPUT` selects the screenshot directory. The script disables only cross-document navigation transitions inside its intercepted stylesheet to avoid unrelated Chromium screenshot/navigation aborts.

The release also requires `cache-invalidation-public-and-admin`: enqueue a real isolated maintenance cache-clear job, wait for its worker, then require successful repeated public, robots and admin requests. This covers the shared middleware path behind the 21 October `cache is not defined` incident. Release the small cache fix first so the album release has a fixed previous runtime for rollback.
