# Encrypted Google Drive recovery

Turkish user explanation and agent recovery runbook:
[ARENA_YEDEK_KURTARMA.md](ARENA_YEDEK_KURTARMA.md).

Authorized 2026-11-03. Daily 03:00 **Europe/Istanbul**; last seven verified local
calendar dates, not a Monday reset. Independent Mac offsite exports retain their
latest two verified archives. `SERVER_BACKUPS=off` stays unchanged.

## Credentials and repository

Account: hsynemanet@gmail.com. Folder: ArenaTurka Backups,
ID `1BX5-VkFTskljxuKT4LK0IB7Euzv9Beey`. Dedicated Desktop OAuth client
`ArenaTurka Drive Backup` in `arenaturka-site-kit`; Drive API enabled; consent app
in production. `drive.file` permission only. The existing web login client is
unchanged. The root folder ID is an operational boundary, not an IAM boundary.

Server private directory `/root/.config/arenaturka-drive-backup` (0700) holds
`rclone.conf`, `password`, and `repository.json` (0600). Never commit them.
The repository identity is pinned before all use/deletion. Restic repository v2,
`rclone:arenaturka-drive:restic`, requires restic >=0.16.4 and rclone >=1.60.1.
Mac tools are installed through Homebrew. Server tools use Ubuntu packages.
Mac credentials/metadata live in `~/.config/arenaturka-drive-backup`; the separate
recovery password is verified in login Keychain, service `arenaturka-drive-restic`,
account `hsynemanet@gmail.com`. Do not print its value. Protect the Mac login and
SSH key. Google consent revocation can stop access; reauthorize the same client.
An additional private Apple Passwords entry, **ArenaTurka Yedek Kurtarma**,
holds the same recovery key and instructions. The user confirmed access to its
password on iPhone on 2026-11-03. If both Mac and server are lost, a complete
download of the Drive repository plus this key supports local Restic recovery
without the old OAuth token. Never print the key or include it in this repository.

## Coverage and consistency

`deploy/drive-backup.py` stages a consistent SQLite online backup, every persistent
application data file and media object, the source checkout including private env
files, and a Git bundle of all replicated GitHub branches/tags/notes. Metadata includes package,
service, mount, image and source revision inventories. `/etc`, `/home`, root SSH,
root configuration and Docker client configuration, `/usr/local`, cron and
Let's Encrypt state are included. Symlinks are preserved, never followed.
The manifest records original ownership, permissions, SHA-256 and sizes. Copied RAM staging is owned by root; original ownership is recorded in the
manifest. Read-only media mounts retain source ownership. Downloaded batches may
restore recorded ownership but remain inside the private root-owned 0700 staging
parent on the dedicated mount. Apply manifest ownership deliberately when
restoring to a replacement host.

Node dependencies, build output, caches, Docker live storage, transient OS data,
shell history and disk images are excluded. Current/previous runtime image IDs
are recorded, but their bytes are not exported: disaster recovery rebuilds source
through the release gates. Provider snapshots and immutable storage are not part
of this setup. Historical private GitHub legacy recovery archives/keys remain
independent and must not be deleted or duplicated.

The production deployment lock protects source capture and GitHub recovery-copy updates.
Capture rejects a replica whose main history does not contain the production checkout commit.
The server repository is a read-only recovery copy; GitHub is canonical (GITHUB_DEPLOYMENTS.md). SQLite online backup has
a bounded deadline; the copied database is converted to standalone DELETE journal
mode. Verification opens the isolated copy with immutable read-only SQLite so it
cannot create WAL/SHM sidecars. The live database keeps its existing WAL mode.
Media references are verified against the copied database;
a concurrent edit/deletion or unstable source retries capture up to three times,
then aborts the attempt. RAM capacity is
checked before staging. Staging and downloaded verification copies exist only in
`/run/arenaturka_drive_backup`; Restic metadata cache is also RAM-only and
removed after the operation. There are no persistent server backup archives.
A failed attempt cannot promote a snapshot or remove verified history. One process
lock prevents overlapping backup/check runs. Restic locks are never force-unlocked.
Normal stale-lock cleanup runs only when every observed lock belongs to a dead
PID of the current host/user. Live and foreign-host locks are left alone.

Media is exposed at the unchanged recovery path through a private read-only bind
mount, not copied into RAM. Other data, including a consistent SQLite copy, is
staged as before. Capture hashes every media file before upload; a concurrent
media change/deletion cannot pass the later downloaded manifest comparison.
After upload and snapshot identification, the bind mount is removed before
staging cleanup. Cleanup refuses any remaining mount, including after an unmount
failure. The systemd service uses a private mount namespace.

The complete manifest and remote path/type/size inventory are checked first.
Every snapshot file is then restored in batches of at most 128 MiB or 1,000 leaf
entries, hashed and removed before the next batch. A single larger file is handled
alone, up to a 512 MiB hard limit; larger files require a capacity review. Empty
directories and literal glob characters in filenames are covered. Each batch
checks every file's hash, size, type, mode and symlink target against the captured
manifest; missing/extra/unsafe paths or a failed Restic command stop promotion.
Only SQLite remains between batches for integrity, foreign-key, media-reference
and record-count checks. All bytes are actually downloaded, not just metadata.
Restic restore uses grouped pack reads; serial tar dumping was rejected after
measuring excessive Drive request latency. The snapshot format and normal full
restore/independent Mac drill are unchanged. Only then is it
promoted from `pending` to `verified`. Retention explicitly selects the newest
snapshot on each of seven successful Istanbul dates, independent of Restic path
or tag grouping. Pending attempts are removed only after a verified backup. Prune
removes unused blocks permanently **inside this dedicated repository**; it never
empties the Drive account trash or touches unrelated files. `restic check` runs
before retention and after pruning. Sunday 06:00 performs `check --read-data`.

## Installation and operation

Fetch/reconcile both clean Git main checkouts, run mandatory release verification
and Python deployment tests, commit/push, then fast-forward production. Host units
are installed from reviewed Git source with:

```
sudo python3 /opt/arenaturka-astro/deploy/install-drive-backup.py
sudo systemctl start arenaturka-drive-backup.service
# Only after the first verified backup and independent Mac restore drill:
sudo python3 /opt/arenaturka-astro/deploy/install-drive-backup.py --activate
```

This host-only installation does not change the running application image. Any
application publication still requires `python3 /opt/arenaturka-astro/deploy/release.py`
and all existing gates. Installer requires clean main equal to origin/main.

Units: `arenaturka-drive-backup`, `arenaturka-drive-backup-check`,
`arenaturka-drive-backup-watch`, each with `.service` and `.timer`.
Timers are persistent. Backup failure retries twice, 15 minutes apart; at most one
verified routine snapshot per day. Time limit three hours; child processes are
terminated together. Partial RAM work is removed on normal exits and on the next
run after a hard kill. A reboot discards all tmpfs work.

Hourly watch checks failure records, backup age >30 hours, and recorded Mac drill
age >35 days. Separate host notification action uses the existing Brevo SMTP
credentials, never passes them to backup children, and sends to
hsynemanet@gmail.com. Failed mail delivery is retried next watch. Notifications are
transition-based; success is logged and recovery notified once. SMTP acceptance
is not proof of inbox delivery. A powered-off server cannot send these host
notifications. Separate external site monitoring was added on 4 December 2026;
see EXTERNAL_MONITORING.md. It does not replace backup-specific alerts.

Safe operational metadata is in `/var/lib/arenaturka-drive-backup`. Logs contain
only action/error codes, never credentials or private file paths. Diagnose locally
without copying raw credential-bearing subprocess output into chat or Git.
Stop scheduling with `systemctl disable --now` on the three timers; this does not
remove data or restore an older database. Do not purge the repository as rollback.

## Independent monthly Mac drill

`scripts/drive-restore-drill.py` uses the Keychain recovery key and local OAuth
configuration to fetch the latest verified snapshot directly from Drive. It checks
all manifest entries, SQLite, media and required private configuration, then builds
the recovered application in a temporary directory. Matching local dependencies
may be reused read-only by symlink; otherwise `npm ci` uses the recovered Nucleo
license in an environment variable. Builds and dependencies are discarded.

After verification, private env files are removed from the disposable application.
Only the web entrypoint starts; no mail/content/opportunity workers. macOS sandbox
blocks external network while allowing loopback. Homepage HTTP 200 and expected
content are required. Processes and restored private files are removed on exit.
`python3 scripts/drive-restore-drill.py --install` installs the Mac launchd agent.
The agent checks hourly/at login and runs once per Istanbul month, catching up
when the Mac wakes. `--force` performs the initial acceptance drill. Failures and
success are acknowledged over SSH for the host watcher. If both Mac and server
are unavailable, no notification is possible. Local concise evidence:
`~/.config/arenaturka-drive-backup/last-drill.json`.

## Disaster recovery on clean Ubuntu

1. Preserve any surviving data and the current/previous runtime images. Provision
   Ubuntu 24.04, SSH access, Python, Git, Docker/Compose, Nginx, Restic and Rclone.
2. Recover the Restic password from the Mac Keychain and the OAuth/client metadata
   from the protected Mac configuration. Reauthorize Google if needed; never
   initialize over the existing repository. Check its pinned ID.
3. List verified snapshots for host `arenaturka` and tag `arenaturka-recovery-v1`.
   Restore the selected full ID into an **empty isolated directory**. Run
   `python3 deploy/drive-backup.py verify --target /restore/recovery` from a trusted
   source checkout. Restore never targets the active production directory.
4. Review `host/etc`, SSH, users/groups, networking and mounts for the replacement
   host. Do not blindly overwrite the new host's fstab, machine identity or SSH
   keys. Recreate arenadeploy and UID/GID 1000 consistently. Restore Nginx, TLS,
   firewall, service definitions, required private configuration and cron from
   the archive with original permissions/ownership recorded in the manifest.
5. Clone `source.bundle` as bare `/opt/arenaturka-astro.git`, restore reviewed server
   Git hooks/config (adjust host-specific paths), and clone a clean main checkout
   to `/opt/arenaturka-astro`. Reconcile any preserved working-tree differences
   from `recovery/app` through Git. Do not deploy copied source snapshots.
6. Restore `app/data` and private env files to their intended paths, with the
   original ownership/modes. Preserve MEMBER_MAIL_QUEUE_KEY. Do not restore live
   SQLite WAL/SHM files; the backup is a standalone SQLite database.
7. Restore the Nucleo build credential and run the canonical `deploy/release.py`
   gates before enabling public traffic. Check real HTTPS, admin auth, web and
   worker health, media and counts. Treat restored queued mail/jobs deliberately:
   keep outbound services isolated until approving their resumption.
8. Run a new verified Drive backup and independent restore drill, then activate
   timers. Remove only the task's temporary restore/build files. Retain concise
   evidence, the two Mac recovery copies and current/previous verified images.

## Tests

`python3 -m unittest discover -s deploy -p 'test_drive_backup.py' -v` uses synthetic
SQLite/media and disposable local encrypted Restic repositories. Covers eighth-day
retention, pending failures, local timezone/deduplication, wrong repository IDs,
WAL consistency, corrupted/missing files, quota/connection failures, interruption,
remote round trip, same-day crash reconciliation and notification retry/recovery.
No fault injection or retention test touches the production repository.

## Admin health integration

`/admin/teknik` and the information tab report Google Drive evidence only.
The versioned `deploy/astro-status.py` minute collector reads the private worker
state, validates timestamps and exports only allowlisted status/count/date fields
to `data/technical-status.json`. No credentials or repository file names enter
the app. Existing Mac exports remain independent; their status is not relabelled
as a server/Drive backup. SERVER_BACKUPS stays off.

After successful backup/check, the worker lists verified remote snapshots into
private `inventory.json`. The read-only `status` action refreshes this inventory
for installation without uploading, pruning or making a second daily backup.
Run it once after installing reviewed host code, then refresh the minute collector:

```sh
sudo /usr/local/sbin/arenaturka-drive-backup status
sudo systemctl start arenaturka-astro-status.service
```

The dashboard reports unknown for missing/malformed/legacy/stale host evidence;
it warns for failed backup/check/drill, disabled scheduling, backup/inventory
older than 30 hours, full check older than 8 days or drill older than 35 days.
Displayed counts are the last verified remote inventory, not a live Drive request
per page view. The installer updates the existing collector from tracked source.

## RAM capacity

A dedicated persistent systemd mount provides a 2304 MiB tmpfs ceiling, independent
of the default half-RAM /dev/shm limit. It allocates memory only as used. Backup
services require this mount and have a 2560 MiB cgroup ceiling. The preflight still
requires non-media data size (excluding live WAL/SHM) plus 576 MiB staging overhead and a further 256 MiB of available
host RAM; it refuses insufficient capacity rather than reducing verification.
Data growth beyond these limits requires a capacity review, not disabling guards.
The installer refuses active Drive services. No application image is changed.
For incident recovery, `backup --preserve-history` skips all retention and prune;
normal scheduled runs retain the existing seven-successful-date policy.

The 18 December repair removes media-size-dependent RAM usage in both capture
and bounded download verification. Restic/Go child concurrency is two and its soft heap
budget is 256 MiB; the existing cgroup remains the hard limit. Non-media growth
still must pass tmpfs and host headroom guards; neither guard is disabled.
Git capture supplies `safe.directory` only for its explicit checkout/bare source,
so a systemd service without the interactive root HOME can read the trusted
checkout without a wildcard trust exception. Source ancestry and bundle checks
remain mandatory. Incident acceptance uses `--preserve-history` and verifies
that all previously verified snapshot IDs remain present.
