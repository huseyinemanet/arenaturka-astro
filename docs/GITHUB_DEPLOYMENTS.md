# GitHub main and controlled production publication

Authorized migration: 6 December 2026. Canonical private repository:
https://github.com/huseyinemanet/arenaturka-astro

## Normal operation

1. Fetch origin, reconcile concurrent work, review changes and run local release
   and Python checks. Commit/push to GitHub main, or open a pull request for review.
   Never force-push or commit private data/env files.
2. **ArenaTurka CI and Release** automatically verifies main pushes and pull requests:
   locked dependency installation, full application tests, typecheck, production
   build, and Python deployment/recovery tests. Application checks (`Verify`)
   and deployment/recovery checks (`Recovery`) run in parallel on separate
   GitHub-hosted runners. Every push and pull request runs both groups in full.
   A push never publishes.
3. In Actions, choose this workflow, **Run workflow**, branch **main**, and check
   **publish** to intentionally publish the selected revision. Its default is
   unchecked. The Evidence job may reuse the latest successful main push for
   exactly the same commit and workflow, at most six hours old. Otherwise both
   test groups run in full. Select **force_verify** to require fresh GitHub tests.
4. The host validates the GitHub run ID/attempt, repository, workflow, manual event,
   main commit, successful Evidence job and active Publish job through GitHub's API.
   It independently requires either successful current Verify/Recovery jobs with
   actual successful test steps, or the exact source push ID and attempt with both
   full groups successful. Runner outputs alone never authorize reuse.
   It refuses stale revisions, dirty production source and diverged history.
5. The gateway refreshes the recovery repository, fast-forwards clean production,
   and invokes release.py with the expected commit. The real deployment lock is
   inherited continuously. No lock or release gate is bypassed.
6. release.py builds from the official Node base and keeps every existing test,
   security scan, isolated live-data/worker/conflict check, previous-image compatibility,
   public health check and image-only rollback. No CI artifact replaces the server
   build. Existing signed attestations remain supported; the GitHub runner is not
   granted an attestation signing key.

Workflow: https://github.com/huseyinemanet/arenaturka-astro/actions/workflows/release.yml

Reuse is limited to the same repository (including head repository), main branch,
full commit SHA and workflow path. The commit also binds workflow configuration,
locked dependencies, pinned actions and runtime version. Only a completed successful
push can supply evidence; manual runs cannot supply chained reuse. Both required
jobs and their named install/test steps must really have completed successfully.
The latest attempt is checked twice, and each group's completion must be no more
than six hours old. A newer failed, cancelled or pending push/manual run for the
same commit prevents reuse. Incomplete API history, missing jobs/steps, duplicates,
wrong identities, changed attempts, future timestamps, expiry and API errors cause
the runner to select full checks. Evidence is revalidated independently on the host;
if it becomes invalid between selection and publication, publication stops. Retry
with force_verify in that case. No API credentials, test artifacts, application
images or signing keys are copied to authorize reuse. Only run IDs/attempts travel
in the restricted request. All server-side release.py gates still run normally.

GitHub failure can delay a release but does not stop the running site. If main
advances during a release, the existing pre-switch check stops that release;
review current main and dispatch a fresh run. Publication requests queue instead
of cancelling an in-progress release or rollback. Current/previous verified images,
private configuration and persistent data remain protected.

## Accounts and boundaries

The current GitHub plan rejects branch protection for this private repository.
No paid upgrade or public visibility change was made. Review-before-push remains
an operator rule rather than enforced PR approval. Manual publication, exact-run
host authorization and server gates are enforced. Repository administrators can
change workflows, so their account remains a trusted security boundary.

Mac origin fetches GitHub via HTTPS and pushes through its dedicated
`github-arenaturka` SSH alias/repository-scoped write deploy key. The former origin
is `server-backup` and refuses writes. Production origin is
`git@github.com:huseyinemanet/arenaturka-astro.git` with a separate read-only key.
Both baseline branches and release-attestation notes are preserved.

GitHub secrets: `NUCLEO_LICENSE_KEY` (CI license), `ARENA_RELEASE_SSH_KEY`
(restricted gateway key), `ARENA_RELEASE_KNOWN_HOSTS` (pinned host public key).
`ARENA_RELEASE_HOST` is a repository variable. SMTP, OAuth, payment, backup and
administrator SSH credentials remain on their existing hosts. No production
self-hosted GitHub runner is installed. Third-party actions are pinned by full
commit ID and workflow token permissions are read-only.

The `arena-release` system account has a root-owned authorized key with `restrict`
and a forced command. Its only sudo permission is the fixed gateway, without
arguments. It has no interactive command, forwarding or general sudo access.
The temporary job token travels over SSH stdin, is used for API validation only,
and is not persisted or passed to the application release process.

The isolated test databases live on the dedicated 2 GiB tmpfs
`/run/arenaturka_release` (`run-arenaturka_release.mount`). This remains RAM-only
and visible to Docker, but is not removed by logind when an administrator logs
out. Temporary test directories are removed by release.py on success or failure.

## Host operation and recovery

Run the reviewed `deploy/install-github-release.py` as root with `--commit FULL_SHA`
and `--runner-public-key PUBLIC_KEY_FILE` after GitHub has the reviewed commit and
CI succeeds. It loads installed files from Git objects, fast-forwards only a clean
production checkout, installs the restricted account/reverse-copy timer, and updates
the installed Drive backup source-coverage guard. It does not deploy the application.
Private keys must already be provisioned outside Git.

A release uses the systemd unit `arenaturka-github-release-RUN_ID-ATTEMPT` and
continues if SSH disconnects. Before retrying, inspect its journal and
`deploy/release-state.json`. The gateway fails unless release.py succeeds. GitHub
logs include the last 160 journal lines; full details remain on the host. Never
inject faults into production to test this flow.

Application rollback keeps current data and follows the existing image policy.
For authority recovery, use the server bare repository, Mac history and Drive Git
bundle. Do not automatically create a second writable main. First disable GitHub
publication and the recovery timer, compare refs and preserve newer commits, then
explicitly designate the authority and update both origins/instructions. Remove
the replica's read-only hook only when deliberately restoring server authority.
Revoke/replace scoped credentials as appropriate. Never reset/force-push history,
restore old data merely for code rollback, or re-enable the old outbound timer
while GitHub is canonical.
