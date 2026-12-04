#!/usr/bin/env python3
"""One-way, non-forcing copy of canonical Git refs; never deploys application code."""
import fcntl
import json
import os
from pathlib import Path
import subprocess
import sys
from datetime import datetime, timezone

REPOSITORY = Path('/opt/arenaturka-astro.git')
TARGET = 'git@github.com:huseyinemanet/arenaturka-astro.git'
PRIVATE = Path('/root/.config/arenaturka-github-copy')
STATE = Path('/var/lib/arenaturka-github-copy')
PREFIXES = ('refs/heads/', 'refs/tags/', 'refs/notes/')


def git(repository, *args, env=None):
    result = subprocess.run(
        ['git', '--git-dir=' + str(repository), *args], env=env,
        text=True, capture_output=True, timeout=150)
    if result.returncode:
        raise RuntimeError(result.stderr.strip() or 'Git command failed')
    return result.stdout


def local_refs(repository, env=None):
    output = git(repository, 'for-each-ref', '--format=%(objectname) %(refname)',
                 *PREFIXES, env=env)
    refs = dict((ref, sha) for sha, ref in (line.split() for line in output.splitlines()))
    if 'refs/heads/main' not in refs:
        raise RuntimeError('Canonical main is missing; refusing an incomplete copy')
    return refs


def synchronize(repository, target, env=None):
    refs = local_refs(repository, env)
    # Exact object IDs prevent a concurrent push from silently changing this snapshot.
    # No --mirror, --force, leading + refspecs, deletions, fetches or checkout writes.
    git(repository, 'push', '--atomic', target,
        *(sha + ':' + ref for ref, sha in sorted(refs.items())), env=env)
    output = git(repository, 'ls-remote', '--refs', target, env=env)
    remote = dict((ref, sha) for sha, ref in (line.split() for line in output.splitlines()))
    if any(remote.get(ref) != sha for ref, sha in refs.items()):
        raise RuntimeError('GitHub reference verification failed')
    if local_refs(repository, env) != refs:
        raise RuntimeError('Canonical refs changed during copying; retry next cycle')
    return refs


def main():
    STATE.mkdir(mode=0o700, parents=True, exist_ok=True)
    with (STATE / 'lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return 0
        env = dict(os.environ, GIT_TERMINAL_PROMPT='0', GIT_OPTIONAL_LOCKS='0',
                   GIT_CONFIG_NOSYSTEM='1', GIT_CONFIG_GLOBAL='/dev/null',
                   GIT_SSH_COMMAND=(
                       'ssh -F /dev/null -i ' + str(PRIVATE / 'id_ed25519') +
                       ' -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes'
                       ' -o UserKnownHostsFile=' + str(PRIVATE / 'known_hosts') +
                       ' -o ConnectTimeout=15 -o ServerAliveInterval=15'
                       ' -o ServerAliveCountMax=2'))
        status = {'checked_at': datetime.now(timezone.utc).isoformat(), 'target': TARGET}
        try:
            refs = synchronize(REPOSITORY, TARGET, env)
            status.update(ok=True, refs=refs)
            print('GitHub copy verified: ' + refs['refs/heads/main'] +
                  ' (' + str(len(refs)) + ' refs)', flush=True)
        except Exception as error:
            status.update(ok=False, error=str(error))
            print('GitHub copy failed: ' + str(error), file=sys.stderr, flush=True)
        temporary = STATE / 'status.tmp'
        temporary.write_text(json.dumps(status, indent=2) + '\n')
        temporary.replace(STATE / 'status.json')
        if status['ok']:
            temporary.write_text(json.dumps(status, indent=2) + '\n')
            temporary.replace(STATE / 'last-success.json')
        return 0 if status['ok'] else 1


if __name__ == '__main__':
    sys.exit(main())
