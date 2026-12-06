# Source reconciliation, 20 October 2026

Historical record. On 6 December 2026 GitHub became canonical; see
GITHUB_DEPLOYMENTS.md. The original baseline branches remain preserved.

The local and reviewed server application sources are preserved as independent Git histories:

- `baseline/local-20261020`: `0a784e5cb2080fa20e2a7b665c85afad5fe3e34e`
- `baseline/server-20261020`: `c6d38a1b7dfa44451b7caeba8259852443139b4e`

The histories were merged into main. All 1,048 application/document files in each source snapshot (excluding macOS metadata) were compared. The only shared-path differences were the Compose runtime image tag, a blank line in admin.css, and equivalent backup wording in AGENTS.md. The stronger local backup instruction and server CSS formatting were retained. The local REFACTOR_PLAN.md was retained. The server-only post-editor.ts.orig is preserved in the server baseline commit; it is an old editor copy and is deliberately absent from active build inputs. All other source and static assets matched byte for byte.

Private environment files, live databases, media data, dependency installations, build outputs and historical workspace artifacts are outside this repository. The pre-change source archives and hash manifests remain on the Mac at ../artifacts/source-reconciliation-20261020/. No site backup is retained on the server.

The application repository is astro-cms. Its canonical main is the private SSH bare repository `/opt/arenaturka-astro.git` on the existing server; no public hosting or third-party publication was created. The Mac repository retains the full history as an independent copy. The production checkout is `/opt/arenaturka-astro` and has the same origin. Both baseline branches are retained on origin. Non-fast-forward pushes and branch deletions are disabled on the bare repository.

Release gates run all npm tests, Astro typecheck and a production build inside the official Node 24 build stage, with disposable DATA_DIR and without production credentials or production data mounts. The host also runs all Python deployment tests. The existing candidate tests, CSRF/origin checks, live verification and immutable-image rollback remain required. A clean main equal to canonical origin/main is required before building and again before switching. Source commit identity is recorded in the image label and release-state.json.

Local gate validation: 313 tests pass, typecheck reports zero errors, canonical production build passes. A pre-existing test harness omitted React SSR support after ArticleTags was introduced; the harness now renders the real React component for markup comparison, without changing application behavior. A new gate-runner regression test verifies each failure stops the sequence and temporary data is removed. Python tests cover Git divergence, dirty/untracked source, rejection of build-only Dockerfiles, runtime image validation and immutable rollback without Compose or database mutation.
