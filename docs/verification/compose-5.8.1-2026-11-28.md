# Compose 5.8.1 host maintenance — 2026-11-28

Official latest release was rechecked: https://github.com/docker/compose/releases/tag/v5.8.1. Patch includes replica wait, project resolution and stop-hook fixes. Existing single-service Compose config is compatible; no Node engine dependency or major transition.

Updated only /usr/local/lib/docker/cli-plugins/docker-compose from 5.8.0 to 5.8.1 under the deployment lock, using the official linux-x86_64 binary and published SHA-256: cf2713394ca63900da5d00e0be12045634cea93a504e1ab2f2ae24eed7f2d359.

Rollback binary: /usr/local/lib/docker/compose-rollback-v5.8.0. To revert under the deployment lock, copy it to a sibling temporary file and atomically replace the active plugin, then run docker compose version and refresh arenaturka-astro-status.service. No container restart or database restoration is required.

Before/after normalized Compose config matched byte-for-byte. Container ID, immutable image and StartedAt remained identical; healthy throughout. Current image 7467218e6499fceef90cea55595a3f7ac566d6b69f3f6d78844d5e712093687d and previous image 1e9a07b07c9f81281ed96b1a04fd09403f7997ca608b542f968335e5de241f14 remain available. Source, private env, Compose config and database were not changed by this maintenance. No app release.py run was necessary for the host CLI replacement. Production Git source 1701aaa was ahead of runtime source 3acbd4d; unrelated pending changes were not deployed.

Validation on local canonical source 1701aaa: npm run verify:release passed (711 tests, typecheck 0 errors/0 warnings/249 hints, production build and canonical manifest check). Python deployment suite: 81 tests passed. Generated build outputs were removed after validation.

Host status service refreshed and software version cache explicitly cleared. Fresh upstream check 2026-11-28T08:43:38.403Z confirmed installed/latest Compose 5.8.1. Authenticated browser verified Google login, admin dashboard, technical status (0 applicable updates) and technical information displaying 5.8.1. Public homepage and news listing rendered correctly, with index,follow,max-image-preview:large; admin retained noindex,nofollow. Temporary browser tab closed. A separate Python HTTP probe received edge HTTP 403; browser checks succeeded.

Other versions: Node 24.22.3 is the latest official v24 release and satisfies Astro 7.4.13's >=22.23.4 engine. Latest LTS 26.13.1 is a separate major compatibility review, not included. SQLite 3.54.1 is current and bundled with Node. After apt metadata refresh, Nginx 1.24.0-2ubuntu7.21 and Docker Engine 29.1.3-0ubuntu3~24.04.2 matched Ubuntu candidates. Nginx's installed noble-security changelog contains backported security fixes; upstream numbering did not trigger a channel replacement.

Existing technical warnings remain: expired OS security scan evidence and one timed-out deferred error-log write since the existing container started. Neither is proof of a Compose regression; the application was not restarted or security-audited in this host-only maintenance.
