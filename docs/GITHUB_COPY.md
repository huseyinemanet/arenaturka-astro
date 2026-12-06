# GitHub authority and server recovery copy

As of 6 December 2026, https://github.com/huseyinemanet/arenaturka-astro is the
private canonical repository. See GITHUB_DEPLOYMENTS.md for the publication flow.
The former server-to-GitHub copy is retired. Do not re-enable its timer or restore
its revoked write credential: that would create two competing source authorities.

`arenaturka-github-backup.timer` fetches GitHub history into
`/opt/arenaturka-astro.git` every five minutes, independently of the Mac. It never
pushes, force-updates, prunes or deploys. Existing server-only refs are retained;
divergence causes an error. Incoming pushes to this recovery repository are rejected
by a root-owned pre-receive hook. Branches, tags and release-attestation notes are
included. The timer shares the deployment/Drive-capture lock and retries next
cycle when busy. The release gateway refreshes the replica under the same lock
before fast-forwarding production, so a release does not outrun its copy.

Installed code: `/usr/local/lib/arenaturka/github-backup.py`; source:
`deploy/github-backup.py`. A repository-only read-only key and pinned GitHub host
keys live in `/root/.config/arenaturka-github-read/`. Secrets, databases, uploads
and uncommitted work remain outside Git. Drive/Mac data backups remain independent.
Drive capture checks the deployed source commit is reachable from the replica.

```
sudo systemctl status arenaturka-github-backup.timer
sudo systemctl start arenaturka-github-backup.service
sudo cat /var/lib/arenaturka-github-backup/status.json
sudo cat /var/lib/arenaturka-github-backup/last-success.json
sudo journalctl -u arenaturka-github-backup.service -n 30 --no-pager
```

Failures are recorded and retried; no new email alert was added for this copy.
A busy-lock skip does not advance last-success. Disable with
`sudo systemctl disable --now arenaturka-github-backup.timer`. Pausing copying does
not change the running site. For authority recovery, follow GITHUB_DEPLOYMENTS.md
rather than silently making the replica writable.
