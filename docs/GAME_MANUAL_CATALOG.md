# Manual catalog entries

Administrators can create a game at `/admin/oyunlar?yeni=1` without an IGDB result.
A name, HTTPS source and editorial description are required; an optional note
identifies provisional names or reporting that has not been officially confirmed.
Existing game-profile controls remain responsible for subsequent revision-checked edits.
Creation uses the authenticated, CSRF-protected game-import API and database admission.
Repeated submissions with the same name and source return the existing manual entry.

The existing `games.igdb_id` column uses negative integers as a local namespace.
These are not IGDB IDs. Positive IDs retain their existing provider meaning; local
primary keys and article links remain positive. No schema or migration is changed.
Manual records carry `metadata.catalogSource=manual`, local_verified aliases and a
MAX_SAFE_INTEGER refresh deadline. Provider refresh, score sync and translation
exclude them, including explicit image refresh requests. Older runtime rollback
preserves the records and the distant automatic refresh deadline. Provider source
labels are replaced with the recorded source in current public article cards.

Create and assign in a transaction using `createManualGame` and `editAssignment`,
with the article's captured content/control versions. Do not invent provider IDs,
release dates, platforms or final titles. A later real provider record must be
reviewed and reconciled deliberately; name similarity alone cannot merge it.
