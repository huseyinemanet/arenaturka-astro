# Comment moderation

`/admin/yorumlar` provides counts, status/search/date/post/member/link/report filters,
paged selections (maximum 100), and activity summaries. `/admin/yorumlar/:signedId`
shows the article, member registration, private guest email, recent comments,
repeated text and an append-only administrator audit. Guest email is an unverified
claim, not a verified identity. Counts reflect current statuses; historical actions
remain in the audit. Duplicate context examines the latest 500 identity matches;
submission rules examine the latest 50 submissions from the last day.

Migration 0019 adds sidecar tables and triggers without modifying existing values.
Public readers continue to see only approved base rows. Spam/trash are stored as
hidden in the original tables, preserving compatibility with the previous image.
Triggers advance captured versions on legacy status/content writes and keep counter
tombstones after physical deletion. All new moderation, notes and report resolution
use an atomic version check and audit. Bulk conflicts roll back the whole batch.
The previous image has no trash UI or new auditing, but keeps upgraded data readable.

Comment deletion in the current admin is reversible trash. Restore returns to review,
not publication. No automatic purge is configured. Deleting the parent article still
permanently removes its comments through the existing explicit article deletion flow.
Audit starts with this release and cannot reconstruct earlier administrators/actions.
The detail page displays the last 100 audit records; underlying history is retained.

Submission keeps existing hard security/rate limits. Accepted submissions are classified
in the same transaction: configured blocked domains and repeated text go to spam;
links, configured phrases and frequent submissions require review. Nothing is deleted.
The settings page documents literal, newline-separated phrases/domains. Auto-approval
is off by default, requires an authenticated member with the configured approval count,
no currently rejected comments and no risk signal. Guest email never grants trust.

Signed-in members can report a published comment once, with a 5–500 character reason,
same-origin/session-CSRF checks and at most five reports per hour. Reports do not hide
content automatically. Administrators resolve reports and record private notes.

Validation: full release suite, isolated moderation/CSRF/conflict/rollback/rules/report
tests, and `comment-moderation-and-restoration` actual candidate HTTP gate in release.py.
The existing schema preservation and real previous-image compatibility gates still apply.
