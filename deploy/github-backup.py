#!/usr/bin/env python3
"""Fetch canonical GitHub refs into the server recovery repository; never push."""
import fcntl
import json
import os
from pathlib import Path
import subprocess
import sys
from datetime import datetime, timezone

REPOSITORY = Path('/opt/arenaturka-astro.git')
SOURCE = 'git@github.com:huseyinemanet/arenaturka-astro.git'
PRIVATE = Path('/root/.config/arenaturka-github-read')
STATE = Path('/var/lib/arenaturka-github-backup')
PREFIXES = ('refs/heads/', 'refs/tags/', 'refs/notes/')


def git(repository, *args, env=None):
    result = subprocess.run(['git', '--git-dir=' + str(repository), *args], env=env,
                            text=True, capture_output=True, timeout=150)
    if result.returncode:
        raise RuntimeError('Git recovery copy failed: ' + result.stderr.strip())
    return result.stdout


def environment():
    return dict(os.environ, GIT_TERMINAL_PROMPT='0', GIT_OPTIONAL_LOCKS='0',
                GIT_SSH_COMMAND=(
                    'ssh -F /dev/null -i ' + str(PRIVATE / 'id_ed25519') +
                    ' -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes'
                    ' -o UserKnownHostsFile=' + str(PRIVATE / 'known_hosts') +
                    ' -o ConnectTimeout=15 -o ServerAliveInterval=15 -o ServerAliveCountMax=2'))


def remote_refs(repository, source, env):
    output = git(repository, 'ls-remote', '--refs', source, env=env)
    refs = {ref: sha for sha, ref in (line.split() for line in output.splitlines())
            if ref.startswith(PREFIXES)}
    if 'refs/heads/main' not in refs:
        raise RuntimeError('GitHub main is missing; refusing incomplete recovery copy')
    return refs


def synchronize(repository=REPOSITORY, source=SOURCE, env=None):
    refs = remote_refs(repository, source, env)
    # Explicit snapshot IDs, no force/prune/mirror and no updates towards GitHub.
    git(repository, 'fetch', '--atomic', '--no-tags', '--no-write-fetch-head', source,
        *(sha + ':' + ref for ref, sha in sorted(refs.items())), env=env)
    local = git(repository, 'for-each-ref', '--format=%(objectname) %(refname)', *PREFIXES, env=env)
    copied = {ref: sha for sha, ref in (line.split() for line in local.splitlines())}
    if any(copied.get(ref) != sha for ref, sha in refs.items()):
        raise RuntimeError('Recovery reference verification failed')
    if remote_refs(repository, source, env) != refs:
        raise RuntimeError('GitHub changed during copying; retry next cycle')
    return refs


def main():
    STATE.mkdir(mode=0o700, parents=True, exist_ok=True)
    # Shared with deployments and Drive capture: the bundle never races this fetch.
    with open('/tmp/arenaturka-deployment.lock', 'a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print('Deployment/backup active; retry next scheduled cycle')
            return 0
        status = {'checked_at': datetime.now(timezone.utc).isoformat(),
                  'source': SOURCE, 'direction': 'github-to-server'}
        try:
            status.update(ok=True, refs=synchronize(env=environment()))
        except Exception as error:
            status.update(ok=False, error=str(error))
        temporary = STATE / 'status.tmp'
        temporary.write_text(json.dumps(status, indent=2) + '\n')
        temporary.replace(STATE / 'status.json')
        if status['ok']:
            temporary.write_text(json.dumps(status, indent=2) + '\n')
            temporary.replace(STATE / 'last-success.json')
        print(json.dumps(status), flush=True)
        return 0 if status['ok'] else 1


if __name__ == '__main__':
    sys.exit(main())
