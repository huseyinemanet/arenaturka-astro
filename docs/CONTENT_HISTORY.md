# Content concurrency and recoverable history

Follow the application Git workflow in AGENTS.md and OPERATIONS.md. Deploy only reviewed, committed main through `python3 /opt/arenaturka-astro/deploy/release.py`. Runtime data and private environment files never enter Git.

## Schema and write contract

Migration 0007 is additive and checksum registered; its minimum reader is 6. It creates content_versions, content_revisions, content_write_context and SQLite triggers. Existing posts/pages, metadata, publication status, creation/edit timestamps, tags and slug aliases remain unchanged. Each existing content aggregate receives a baseline history record.

Versions are monotonically increasing integers in a separate table, not second-resolution timestamps. SQLite triggers advance versions and capture snapshots on editorial field changes, post-tag changes and publication state changes. Search-index-only and timestamp-only updates do not invalidate an editor. Worker, transfer, ordering and previous-image writes are covered without requiring every caller to adopt the new application API. Original publication/edit dates remain unchanged for metadata workers.

Current HTTP save, archive, trash, restore and permanent-delete actions require the version captured by the rendered editor/list. withContentWrite obtains BEGIN IMMEDIATE, compares the expected version and mutates the aggregate under the same reservation. Missing or stale versions return 409; no content, tags, slug aliases, version or history writes commit on rejection. Content and its trigger-generated snapshots commit or roll back together. Never substitute a freshly read version for the version submitted by an editor, or bypass this guard to make an old tab save.

content_write_context is present only inside a content transaction. Its unique change ID coalesces the post update and tag mutations into one coherent history snapshot, recording the authenticated actor and action. It is deleted before commit; rollback removes it too. Unwrapped worker or legacy writes are labelled system changes. Version numbers may skip because multiple mutations form one save.

## History and restoration

Keep the last 50 committed aggregate snapshots per entity. Snapshots include content and editable metadata, plus tag IDs for posts. The editor renders summary records only. `/admin/gecmis?tur=post|page&id=ID&surum=VERSION` compares one selected snapshot with the current record, including escaped text/HTML source. History and comparison routes require admin authentication and are private/no-store.

An explicit CSRF-protected, confirmed restore goes through ordinary slug/reference validation and the same current-version guard. It creates a new draft; it never automatically republishes content. The saved state being replaced remains in history subject to the 50-record limit. Post tags, cover, excerpt, author/category and page footer/layout restore with the content. The original creation date and current page ordering stay intact. Deleted referenced tags/authors/categories and occupied slugs must be resolved before restoration; do not silently reassign or discard them.

Permanent deletion purges the entity's body history. A small deleted version-counter tombstone remains so that ID reuse cannot let an old tab overwrite a new entity with the same ID. Never reset that counter when an ID is reused. Permanent deletion does not provide an undelete feature.

A 409 in the editor leaves fields and the submitted version unchanged. The inline error offers the current record in a new tab and an optional local JSON download of the unsaved form without CSRF. Comparing/copying edits is explicit; the client never silently updates its version token or force-saves stale content. Confirming a history restore explicitly abandons unsaved edits in that tab; the confirmation explains this.

## Required release gates

The full npm suite includes real API tests for stale and missing versions, simultaneous processes, archive/trash resurrection prevention, stale restoration, coherent tag history, worker/legacy writes, rollback on errors, slug conflicts, bounded retention and reused IDs. Existing API fixtures now send the version a rendered current form would contain. Dedicated stale tests deliberately keep old versions or omit them.

release.py additionally exercises real HTTP creation, rendered version tokens, fresh/stale saves, state changes and draft history restoration for both posts and pages against the disposable upgraded live-data copy. A failed conflict/history check blocks the production switch. The previous immutable image then edits the same fixtures; database triggers must advance versions and preserve its writes in history. It retains data/schema compatibility, but the previous image's old HTTP handlers do not gain the new application's conflict guard merely by rolling back. Both immutable images remain available after verified deployment.

Image rollback continues to retain upgraded data and history. No automatic database restore or down migration is introduced. Live integrity, migration-ledger, health, data-inode and private-env checks remain mandatory.

## Draft list bulk publication

The draft list supports page selection and a bounded snapshot of up to 100 matching drafts across pages. Only IDs, titles and captured content versions are sent to the client. The confirmation lists the exact selected titles. Each publication calls the existing authenticated, CSRF-protected `publish-post` action sequentially, retaining its captured version, validation, sponsorship checks and atomic history write. There is no unbounded batch write in the HTTP process and no version refresh on failure.

Progress reports individual results. Validation and version conflicts skip that item; lost authorization, server availability or uncertain network outcomes stop remaining requests. Completed publications remain committed. Stopping finishes the current request, then leaves the remaining drafts untouched. The tab must stay open; leaving interrupts further requests. A network-uncertain item requires checking the refreshed list, rather than automatic replay. Selection is held only in the current page, and successful items cannot be reselected until the list is refreshed.
