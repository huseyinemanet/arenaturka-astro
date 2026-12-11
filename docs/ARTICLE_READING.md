# Article reading and member likes

`/hesabim#begendigim-yazilar` shows only the signed-in member's liked published
posts, newest like first, ten per page. Drafts and other members' likes are not
exposed. The account response remains private/no-store. Guest likes transferred
on sign-in use the existing persistent post-likes implementation.

A selected YouTube cover is stored as an ordinary sanitized embed figure with
both `arena-embed` and `article-cover-video` classes and a `data-media-url` URL.
Only a valid YouTube selection is promoted to the cover; it is omitted from the
rendered body without changing stored content. Other videos remain in the body.
The original cover image remains available for cards and social metadata. The
cover renders the YouTube privacy-enhanced iframe immediately, without autoplay,
a custom poster or a separate source caption, inside an 8px frame. Body embeds
retain their existing click-to-load behavior.

Liked hearts use red within the existing share button. Article tables use
proportional numerals. Body figure images have a 6px radius, no pointer events,
selection or WebKit dragging. On desktop the context sidebar is sticky with a
viewport-bounded scroll area; the outer layout uses overflow:clip so it does not
create an intervening scroll container. Mobile keeps normal document flow.

Verification: isolated cover extraction/sanitization and member-list tests;
post-likes HTTP gate checks account authentication and private published-only
listing. Browser checks cover activation, red heart, sticky position after page
scroll and account pagination. No migration or private configuration change.
