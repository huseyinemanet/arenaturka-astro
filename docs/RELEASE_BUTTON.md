# Admin release button

The "Sunucu surumu" card on `/admin/teknik` lets an administrator publish the reviewed `origin/main` commit without SSH. It does not change how releases work: the only thing that ever publishes is `deploy/release.py`.

## Flow

1. `arenaturka-release-check.timer` runs `release-runner.py check` every 10 minutes (root). It fetches origin, compares the running commit (`deploy/release-state.json` `source_commit`) with `origin/main` and writes `data/release-status.json`.
2. The page reads that file. If a newer commit exists, a member administrator with an elevated session can press the button. `POST /api/release` checks CSRF, Origin, role and explicit confirmation, then writes `data/release-request.json` (id, commit, actor, time) with `link()`, so only one request can wait.
3. `arenaturka-release-apply.path` sees the request and starts `release-runner.py apply` (root). The runner deletes the file, validates it strictly, fetches origin, requires the requested commit to equal current `origin/main`, requires a clean `main` checkout, fast-forwards it and runs `python3 deploy/release.py`. Status and the stage names from release.py's `TIMING` lines go back to `release-status.json`; the full log is `/var/lib/arenaturka-release/last-release.log` (root only).
4. The page polls `/api/release` while the release runs. The web container restarts during the switch, so failed polls are normal.

## Security model

- The web container stays read-only without Docker socket or root. It can only create the request file; it never runs a command.
- The request is untrusted input: exact keys, 32-hex id, 40-hex commit, actor charset, 10 minute lifetime, owner uid 1000, size limit, `O_NOFOLLOW`, always deleted. Nothing from it reaches a command line. The runner runs one fixed command.
- Status writes use temp file + `os.replace`, so a planted symlink is replaced, never followed.
- A stale request cannot publish a different commit: if origin moved, the request fails and the admin must review again.
- A dirty or non-main production checkout is never overwritten; the runner refuses and says so.
- Release gates, attestation, locks, rollback and image retention are untouched. A failed release leaves production on the previous verified image.
- Code still reaches production only through Git (Mac -> origin). The button publishes commits that are already on `origin/main`.

## Install (once, as root, from a clean production checkout equal to origin/main)

```bash
python3 /opt/arenaturka-astro/deploy/install-release-runner.py            # install, units stay off
python3 /opt/arenaturka-astro/deploy/install-release-runner.py --activate # enable path watcher + check timer
```

`release.py` does not update the installed copy at `/usr/local/sbin/arenaturka-release-runner`. After a release that changes `deploy/release-runner.py`, re-run the installer from the clean checkout. Remove the feature with `systemctl disable --now arenaturka-release-apply.path arenaturka-release-check.timer`.

Tests: `python3 -m unittest deploy/test_release_runner.py` and `scripts/release-control.test.mjs`.
