# Article likes

Published articles expose a shared outline Control with the existing Nucleo heart,
count and aria-pressed state immediately before Edit. Anonymous visitors see it
at the right edge. No new button variant is introduced. The HTML contains no
personal state: the same-origin private/no-store API loads the current total,
selection and CSRF token. Failed requests restore the prior display and expose
an accessible status. Focus and bfcache restores refresh the current state.

Migration 0029 adds post_likes, post_like_claims and bounded short-lived rate
counters. Each article/actor pair is unique. The total comes from those durable
records, never browser storage or a process-local counter. Desired-state writes
are idempotent. Article deletion cascades; editing/renaming does not affect likes.
Member deletion removes that member's likes. No liker identities are public.

Anonymous identity uses arena_like_visitor (random 256-bit value, HttpOnly,
Secure on HTTPS, SameSite=Lax, path /, 400 days). Only its SHA-256 hash is stored.
Clearing cookies or using another browser can produce another guest identity;
this is not a unique-human counter. IP is used only as a hashed short-lived rate
key, never as identity. Limits: 60 writes/actor/minute, 120/IP/minute and 1200
sitewide/minute. Expired rate rows are pruned during accepted writes.

Password login, Google login and Google signup merge all of that browser's guest
likes in the same transaction as session issuance. Existing account/article pairs
are deduplicated. The guest cookie is cleared and its hash retired, so concurrent
or replayed guest requests cannot recreate the transferred likes. The retirement
record contains no member link. Failed transactions preserve the previous state.

POST /api/post-likes/{id} requires same origin, a matching cookie/session CSRF,
a streamed JSON body of at most 1024 bytes and a boolean desired `liked` state.
Authorization and publication status are checked within shared database admission.
Only GET/POST on the exact numeric route bypass administration. Login/auth tokens
and personal like state must never enter shared HTML caches.

Validation: post-likes.test.ts covers guest/member behavior, deduplication,
rollback, revoked sessions, input/CSRF/origin checks and persistent rate limits.
check-post-likes-http.mjs starts its own synthetic database/server and verifies
actual public routing, simultaneous duplicate requests, server restart persistence,
real password-login merging, stale guest rejection, private state and unlike.
The canonical release.py runs this check as post-likes-persistence-and-login.
Previous images retain the additive tables and records when rolling back; the
button/API are unavailable until a supporting image is running again.
