# Newsroom draft endpoint

`/api/newsroom/drafts` lets the newsroom automation create and update posts without driving the editor UI. Records are saved as **draft** unless the request explicitly sends `status: "published"`, which publishes (a new post, or a captured-version update of an existing draft). It cannot schedule, archive or change a record that is not a draft. It is part of the existing application, not a separate service.

## Contract

- Authentication is the existing administrator session with its 12-hour elevation, same-origin `Origin` and the session CSRF token. No new credential type exists. `GET` returns the CSRF token (private/no-store JSON) together with an optional draft (`?id=`) and event binding (`?event_key=`).
- `POST` takes strict JSON: `csrf`, `event_key`, `title`, `content`, `category_id`, `author_id` and required `cover`, at least one of `tag_ids`/`new_tags`, `game_id` (required on create; omitted on update keeps the current game), optional `slug`, `excerpt`, plus `id` and the captured `version` for updates. Unknown fields return 400; any `status` other than `draft` or `published` returns 403 `draft_only`. Body limit is 2 MiB.
- It calls the editor's own `savePost` path: `withContentWrite`, the submitted captured version, slug/tag/sponsorship checks, `validateAlbumContent` (album markers resolve exactly as in the editor), `validCover`, and the content history triggers. History records the operation as `newsroom-draft`.
- Inside the same `BEGIN IMMEDIATE` transaction an update re-checks that the record is still `draft` (409 `not_draft` otherwise) and binds the event key. The version guard is never refreshed on the caller's behalf: stale or missing versions return 409 `conflict`.

## Idempotency

Migration 0018 adds `newsroom_drafts`: SHA-256 of the event key, post ID, request hash and the content change ID that wrote it. The binding commits with the draft. A retry of a committed request is replayed (200, `replayed: true`) only while the latest saved state still carries that change ID, so a later human edit turns the retry into a 409. A second create with a different payload returns 409 `already_created` with the existing ID. A draft deleted after creation returns 410 `deleted`; it is never recreated. Bindings have no foreign key on purpose, so this tombstone survives deletion.

## Automation helper

`python3 automation/newsroom_draft.py save-draft --token TOKEN --event DRAFT.json` reads the session from `ARENATURKA_CMS_COOKIE`, renews the lease, fetches the CSRF token, records `save_intent`, renews again and posts. Success is recorded as a draft receipt only after a re-read confirms status `draft`, the binding and the version; evidence files never contain the CSRF token. Network failures and 5xx leave `save_intent` for an idempotent retry. Definite rejections are recorded as `pending`/`human_action` with the response as reconciliation evidence. Updates use the version from the previous receipt (or an explicit reviewed `version`), never a fresh read.

## Release

The full npm suite runs `scripts/newsroom-drafts.test.mjs`. `release.py` runs the `newsroom-draft-endpoint` candidate gate (HTTP create, replay, captured-version update, stale 409, publication 403, non-draft 409, foreign origin and CSRF rejection) on the disposable upgraded database. The previous image ignores the additive table.

## Automation token

A browser session expires (administrator elevation lasts about 12 hours), so the unattended macOS run uses one long-lived credential instead. `POST /api/newsroom/token` (`{csrf, action: create|revoke}`) and `GET` for status are administrator-only; the raw `arn_` + 64 hex token is returned once on create and only its SHA-256 digest is stored in `settings` (`newsroom_token`, 365 days, one token at a time, creating a new one retires the old one). `python3 automation/newsroom.py token create|status|revoke` drives this with the human `.editorial/cms-cookie` and writes `.editorial/newsroom-token` (0600) without printing it.

The middleware accepts `Authorization: Bearer arn_...` only for `/api/newsroom/drafts` (GET, POST), `/api/newsroom/media` (POST), `/api/tags` (GET), `/api/post-game-search` (GET) and `/api/albums` (GET), only when no human session is present, and re-checks the stored digest and expiry on every request. The token cannot reach any other route, can publish only through the draft endpoint's explicit `published` status (non-draft records still cannot be changed), cannot open preview pages and cannot mint, extend or revoke itself. Origin and a per-token derived CSRF value are still required. Revoke it with `newsroom.py token revoke` if it may have leaked. The `newsroom-token` gate in `release.py` checks the allow list, revocation and cleanup over HTTP on the candidate.
