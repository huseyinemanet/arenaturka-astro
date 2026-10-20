# ArenaTurka Astro operations

- Production is https://arenaturka.com. The old forum and astro subdomain are retired.
- Read OPERATIONS.md before deployments, backup changes or server cleanup.
- Inspect current server source and running image before changing a deployed build. Preserve concurrent edits.
- Use one compose.yaml, production origin at build and runtime, and an isolated database for tests. Do not accumulate override files or build artifacts on the server.
- Preserve production data and private environment files. Keep only the current and one previous Astro runtime image after verified deployment.

- Do not retain site backups on the server. Keep SERVER_BACKUPS=off; export directly to Mac. Do not recreate a server backup timer or maintenance snapshot retention.

- Deploy only with `python3 /opt/arenaturka-astro/deploy/release.py` after reviewing the current server source. Never derive a new release FROM an existing application image. Both Dockerfiles must remain equivalent independent builds. Do not use historical per-change deploy scripts.

- `astro-cms` is the application Git repository. Canonical origin is `arenaturka:/opt/arenaturka-astro.git`; local and production main must agree. Preserve both baseline branches. Never force-push, overwrite uncommitted production edits, or commit data/private env files.
- Before release, commit and push reviewed source; only fast-forward a clean production checkout. Release requires full tests, typecheck and production build via `npm run verify:release` plus Python deployment tests. Never bypass failing gates. Image selection is ignored deploy/runtime.env; do not rewrite tracked compose.yaml for releases.
