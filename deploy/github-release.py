#!/usr/bin/env python3
"""Restricted SSH gateway. Only a verified, manual GitHub run may request release."""
import fcntl
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import urllib.request

REPO = 'huseyinemanet/arenaturka-astro'
REPO_ID = 1483535376
WORKFLOW = '.github/workflows/release.yml'
ROOT = Path('/opt/arenaturka-astro')
SOURCE = 'git@github.com:' + REPO + '.git'


def request_fields(payload):
    if not isinstance(payload, dict) or set(payload) != {'sha', 'run_id', 'attempt', 'token'}:
        raise ValueError('Invalid release request fields')
    if not isinstance(payload['sha'], str) or not re.fullmatch('[0-9a-f]{40}', payload['sha']):
        raise ValueError('A full commit ID is required')
    if any(type(payload[k]) is not int or payload[k] < 1 for k in ('run_id', 'attempt')):
        raise ValueError('Invalid run identity')
    token = payload['token']
    if not isinstance(token, str) or not 1 <= len(token) <= 4096 or any(c.isspace() for c in token):
        raise ValueError('Invalid ephemeral GitHub credential')
    return payload


def verify_run(payload, run, jobs):
    expected = {'id': payload['run_id'], 'run_attempt': payload['attempt'],
                'event': 'workflow_dispatch', 'head_branch': 'main',
                'head_sha': payload['sha'], 'path': WORKFLOW, 'status': 'in_progress'}
    if any(run.get(key) != value for key, value in expected.items()):
        raise ValueError('Only the currently executing manual main release is authorized')
    if run.get('repository', {}).get('id') != REPO_ID or run.get('repository', {}).get('full_name') != REPO:
        raise ValueError('Unexpected GitHub repository')
    if jobs.get('total_count', 101) > 100:
        raise ValueError('Unexpected workflow job count')
    publishing = [j for j in jobs.get('jobs', []) if j.get('name') == 'Publish']
    for name in ('Verify', 'Recovery'):
        checks = [j for j in jobs.get('jobs', []) if j.get('name') == name]
        if len(checks) != 1 or checks[0].get('conclusion') != 'success' or checks[0].get('status') != 'completed':
            raise ValueError('Required GitHub verification has not passed: ' + name)
    if len(publishing) != 1 or publishing[0].get('status') != 'in_progress':
        raise ValueError('No active Publish job')


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def api(path, token):
    request = urllib.request.Request('https://api.github.com/repos/' + REPO + path,
                                    headers={'Authorization': 'Bearer ' + token,
                                             'Accept': 'application/vnd.github+json',
                                             'User-Agent': 'ArenaTurka-Release-Gateway'})
    with urllib.request.build_opener(NoRedirect()).open(request, timeout=30) as response:
        return json.load(response)


def git(*args):
    return subprocess.check_output(['git', '-C', str(ROOT), *args], text=True).strip()


def prepare_checkout(sha):
    if git('remote', 'get-url', 'origin') != SOURCE:
        raise RuntimeError('Production origin must be the canonical private GitHub repository')
    if git('symbolic-ref', '--short', 'HEAD') != 'main' or git('status', '--porcelain', '--untracked-files=all'):
        raise RuntimeError('Production checkout must be clean main; preserve concurrent work')
    if git('ls-remote', '--exit-code', 'origin', 'refs/heads/main').split()[0] != sha:
        raise RuntimeError('Requested commit is no longer GitHub main; dispatch the current revision')
    git('fetch', '--atomic', 'origin', 'refs/heads/main:refs/remotes/origin/main')
    if git('rev-parse', 'origin/main') != sha:
        raise RuntimeError('GitHub main changed during fetch')
    # No reset/checkout overwrite; Git refuses diverged history.
    git('merge', '--ff-only', sha)
    if git('rev-parse', 'HEAD') != sha:
        raise RuntimeError('Fast-forward did not produce the requested source')


def execute(sha):
    if not re.fullmatch('[0-9a-f]{40}', sha):
        raise ValueError('Invalid commit')
    with open('/tmp/arenaturka-deployment.lock', 'a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        spec = importlib.util.spec_from_file_location('github_backup', Path(__file__).with_name('github-backup.py'))
        backup = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(backup)
        copied = backup.synchronize(env=backup.environment())
        if copied.get('refs/heads/main') != sha:
            raise RuntimeError('Recovery copy does not contain the requested main')
        prepare_checkout(sha)
        # The lock is inherited without a gap; release.py validates and reacquires
        # the same real lock and independently rechecks the exact source commit.
        subprocess.run(['python3', str(ROOT / 'deploy/release.py'),
                        '--expected-commit', sha, '--lock-fd', str(lock.fileno())],
                       pass_fds=(lock.fileno(),), check=True, cwd=ROOT)
        state = json.loads((ROOT / 'deploy/release-state.json').read_text())
        if state.get('source_commit') != sha:
            raise RuntimeError('Published revision verification failed')
        print('VERIFIED_GITHUB_RELEASE ' + sha, flush=True)


def gateway():
    raw = sys.stdin.buffer.read(16385)
    if len(raw) > 16384:
        raise ValueError('Release request too large')
    payload = request_fields(json.loads(raw))
    token = payload.pop('token')
    run = api('/actions/runs/' + str(payload['run_id']), token)
    jobs = api('/actions/runs/' + str(payload['run_id']) + '/attempts/' + str(payload['attempt']) + '/jobs?per_page=100', token)
    verify_run(payload, run, jobs)
    del token, raw
    unit = 'arenaturka-github-release-' + str(payload['run_id']) + '-' + str(payload['attempt'])
    # The actual release survives a closed SSH session; output stays in journald.
    result = subprocess.run(['systemd-run', '--wait', '--collect', '--unit=' + unit,
                             '--setenv=HOME=/root',
                             '--property=Requires=run-arenaturka_release.mount',
                             '--property=After=run-arenaturka_release.mount',
                             '--property=RuntimeMaxSec=3300', '--property=Type=exec',
                             '--property=StandardOutput=journal', '--property=StandardError=journal',
                             '/usr/bin/python3', str(Path(__file__).resolve()), '--execute', payload['sha']])
    subprocess.run(['journalctl', '-u', unit, '-n', '160', '--no-pager'])
    if result.returncode:
        raise RuntimeError('Production release failed; inspect the host unit journal')


if __name__ == '__main__':
    try:
        if os.geteuid() != 0:
            raise RuntimeError('The restricted gateway must run as root')
        if len(sys.argv) == 3 and sys.argv[1] == '--execute':
            execute(sys.argv[2])
        elif len(sys.argv) == 1:
            gateway()
        else:
            raise ValueError('Invalid gateway invocation')
    except Exception as error:
        # Do not print token-bearing payloads, HTTP bodies or request headers.
        print('GitHub release rejected/failed: ' + type(error).__name__, file=sys.stderr)
        sys.exit(1)
