# Private GitHub code copy

The supplementary repository is https://github.com/huseyinemanet/arenaturka-astro
and must remain private. The canonical origin stays
`arenaturka:/opt/arenaturka-astro.git`; production still uses `deploy/release.py`.
GitHub Actions are disabled on the copy. No site release is triggered by copying.
Do not edit or merge on GitHub: changes belong in the canonical repository first.

The independent host timer `arenaturka-github-copy.timer` runs every five minutes
(first run two minutes after boot). It pushes committed branches, tags and notes
directly from the canonical bare repository using an atomic, non-forcing push,
then compares remote reference IDs. Local uncommitted work, ignored private env
files, databases, uploads and build outputs are not included. Existing committed
history was reviewed before initial upload; never commit private material.

Concurrent canonical updates cause verification to fail and retry next cycle.
A failed copy never blocks Git pushes or production releases. A GitHub-only edit
that diverges blocks synchronization instead of being overwritten. GitHub-only
refs are retained: there is no automatic deletion or force push. Inspect divergent
work before resolving it; never force-push either repository.

The installed script is `/usr/local/sbin/arenaturka-github-copy`, copied from the
reviewed Git commit's `deploy/github-copy.py`. Service/timer definitions are also
versioned under `deploy/`. No production checkout, release script, hook or runtime
image needs modification to install these host-only files.

Authentication uses a dedicated write-enabled deploy key for this repository only.
Its private key and pinned GitHub host keys live in root-only
`/root/.config/arenaturka-github-copy/`. The private key never enters Git or the
application container. GitHub host keys are obtained from GitHub's HTTPS meta API.
The service has read-only filesystem access except its own status directory.

## Check and retry

```
sudo systemctl status arenaturka-github-copy.timer
sudo systemctl start arenaturka-github-copy.service
sudo cat /var/lib/arenaturka-github-copy/status.json
sudo cat /var/lib/arenaturka-github-copy/last-success.json
sudo journalctl -u arenaturka-github-copy.service -n 30 --no-pager
```

`status.json` records the latest attempt, including failures; `last-success.json`
retains the last verified copy. The journal records failures; no new email alerts
are sent. Check freshness during routine operations. The timer retries failures.
This is a code-history copy, not a replacement for Drive/Mac data backups or a
standby web server. Periodic recovery checks must include this distinction.

## Disable or recover

Disable with `sudo systemctl disable --now arenaturka-github-copy.timer` and stop
the service if active. Revoke its deploy key in this repository's GitHub settings
when retiring the integration. This does not affect production or canonical Git.
To recover code, clone this private repository and fetch `refs/notes/*` explicitly
if release notes are needed. Data and private configuration come from the separate
verified recovery backups. GitHub is not automatically promoted to canonical origin.
