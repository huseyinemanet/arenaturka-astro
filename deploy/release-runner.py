#!/usr/bin/env python3
"""Host-side release runner for the admin "publish" button.

The web container is read-only and has no Docker or root access. It can only
drop a small request file into the shared data directory. This root service
treats that file as untrusted input: it accepts a strictly validated request
for the exact commit that is currently canonical origin/main, fast-forwards the
clean production checkout, then runs the one existing release entrypoint
(deploy/release.py). It never builds a command from request contents and never
bypasses release gates, locks or rollback.

  check  - fetch origin and publish pending-commit status for the admin page
  apply  - consume one release request and run the release

Installed to /usr/local/sbin by deploy/install-release-runner.py; release.py
does not update the installed copy.
"""
import argparse
import fcntl
import json
import os
import re
import secrets
import stat
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

APP = Path('/opt/arenaturka-astro')
DATA_UID = 1000
REQUEST_NAME = 'release-request.json'
STATUS_NAME = 'release-status.json'
LOCK_PATH = '/run/arenaturka-release-runner.lock'
LOG_DIR = Path('/var/lib/arenaturka-release')
REQUEST_TTL = timedelta(minutes=10)
MAX_REQUEST_BYTES = 4096
MAX_PENDING = 20
COMMIT_RE = re.compile(r'[0-9a-f]{40}')
ID_RE = re.compile(r'[0-9a-f]{32}')
ACTOR_RE = re.compile(r'[A-Za-z0-9:_.@-]{1,64}')
REQUEST_KEYS = {'id', 'commit', 'requested_at', 'actor'}
STAGE_RE = re.compile(r'^TIMING (\S+)')


def utc_now():
    return datetime.now(timezone.utc)


def iso(moment):
    return moment.replace(microsecond=0).isoformat().replace('+00:00', 'Z')


def write_json(directory, name, payload, uid=None):
    """Atomic replace; a planted symlink at the target is replaced, never followed."""
    directory = Path(directory)
    temporary = directory / ('.%s.%s.tmp' % (name, secrets.token_hex(6)))
    fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    try:
        with os.fdopen(fd, 'w') as handle:
            json.dump(payload, handle, separators=(',', ':'))
            handle.flush()
            os.fsync(handle.fileno())
        if uid is not None and os.geteuid() == 0:
            os.chown(temporary, uid, uid)
        os.replace(temporary, directory / name)
    except BaseException:
        try:
            os.unlink(temporary)
        except OSError:
            pass
        raise


def read_status(data):
    try:
        fd = os.open(Path(data) / STATUS_NAME, os.O_RDONLY | os.O_NOFOLLOW)
        with os.fdopen(fd) as handle:
            value = json.load(handle)
        return value if isinstance(value, dict) and value.get('schema') == 1 else {}
    except (OSError, ValueError):
        return {}


def consume_request(data, owner_uid=DATA_UID, now=None):
    """Read and delete the request file. Returns (request, None) or (None, reason)."""
    path = Path(data) / REQUEST_NAME
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except FileNotFoundError:
        return None, None
    except OSError:
        _unlink(path)
        return None, 'Request file could not be opened safely'
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode):
            return None, 'Request is not a regular file'
        if owner_uid is not None and info.st_uid != owner_uid:
            return None, 'Request has an unexpected owner'
        if info.st_size > MAX_REQUEST_BYTES:
            return None, 'Request is too large'
        raw = os.read(fd, MAX_REQUEST_BYTES + 1)
    finally:
        os.close(fd)
        _unlink(path)
    try:
        request = json.loads(raw)
    except ValueError:
        return None, 'Request is not valid JSON'
    return validate_request(request, now or utc_now())


def _unlink(path):
    try:
        os.unlink(path)
    except OSError:
        pass


def validate_request(request, now):
    if not isinstance(request, dict) or set(request) != REQUEST_KEYS:
        return None, 'Request has unexpected fields'
    values = [request[key] for key in sorted(REQUEST_KEYS)]
    if not all(isinstance(value, str) for value in values):
        return None, 'Request fields must be text'
    if not ID_RE.fullmatch(request['id']) or not COMMIT_RE.fullmatch(request['commit']):
        return None, 'Request id or commit is malformed'
    if not ACTOR_RE.fullmatch(request['actor']):
        return None, 'Request actor is malformed'
    try:
        requested = datetime.fromisoformat(request['requested_at'].replace('Z', '+00:00'))
    except ValueError:
        return None, 'Request time is malformed'
    if requested.tzinfo is None or now - requested > REQUEST_TTL or requested - now > timedelta(minutes=1):
        return None, 'Request is expired'
    return request, None


def git(app, *args):
    return subprocess.run(['git', '-C', str(app), *args], check=True, text=True,
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE).stdout.strip()


def running_commit(app):
    """Commit of the verified running image, falling back to the checkout HEAD."""
    try:
        state = json.loads((Path(app) / 'deploy/release-state.json').read_text())
        commit = state.get('source_commit')
        if isinstance(commit, str) and COMMIT_RE.fullmatch(commit):
            return commit
    except (OSError, ValueError):
        pass
    return git(app, 'rev-parse', 'HEAD')


def source_state(app, fetch=True):
    if fetch:
        git(app, 'fetch', '--quiet', 'origin', '+refs/heads/main:refs/remotes/origin/main')
    current = running_commit(app)
    available = git(app, 'rev-parse', 'refs/remotes/origin/main')
    pending = []
    if current != available:
        try:
            lines = git(app, 'log', '--format=%H%x09%s', '-n', str(MAX_PENDING),
                        current + '..' + available).splitlines()
        except subprocess.CalledProcessError:
            lines = []
        for line in lines:
            commit, _, subject = line.partition('\t')
            pending.append({'commit': commit, 'subject': subject[:160]})
    dirty = bool(git(app, 'status', '--porcelain', '--untracked-files=all'))
    return {'current': current, 'available': available, 'pending': pending, 'dirty': dirty,
            'branch': git(app, 'symbolic-ref', '--short', 'HEAD')}


def publish(data, previous, state, run=None):
    status = {'schema': 1, 'state': 'idle', 'checkedAt': iso(utc_now()), **state}
    status['run'] = run if run is not None else previous.get('run')
    if run is not None:
        status['state'] = run.get('result') or 'running'
    elif isinstance(previous.get('run'), dict):
        status['state'] = 'idle'
    write_json(data, STATUS_NAME, status, DATA_UID)
    return status


def try_lock(path=LOCK_PATH):
    handle = open(path, 'a')
    try:
        fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        handle.close()
        return None
    return handle


def check(app, data, lock_path=LOCK_PATH):
    lock = try_lock(lock_path)
    if lock is None:
        return 0  # a release is running; it owns the status file
    with lock:
        previous = read_status(data)
        publish(data, previous, source_state(app))
    return 0


def apply(app, data, release_command, lock_path=LOCK_PATH, log_dir=LOG_DIR, owner_uid=DATA_UID, busy_wait=30):
    lock = try_lock(lock_path)
    if lock is None:
        # Busy (for example a manual release): keep the request for its 10 minute lifetime and
        # pause so the path unit does not retrigger in a tight loop.
        time.sleep(busy_wait)
        return 75
    with lock:
        request, reason = consume_request(data, owner_uid=owner_uid)
        if request is None and reason is None:
            return 0
        previous = read_status(data)
        started = iso(utc_now())
        base = {'id': (request or {}).get('id', ''), 'commit': (request or {}).get('commit', ''),
                'actor': (request or {}).get('actor', ''), 'startedAt': started}

        def fail(message, state=None):
            run = {**base, 'finishedAt': iso(utc_now()), 'result': 'failed', 'stage': None, 'message': message}
            publish(data, previous, state or fallback_state(app), run)
            print('release request refused: ' + message, file=sys.stderr)
            return 1

        if request is None:
            return fail('Rejected: ' + reason)
        try:
            state = source_state(app)
        except subprocess.CalledProcessError as error:
            return fail('Git fetch failed: ' + (error.stderr or '').strip()[:200])
        if state['branch'] != 'main' or state['dirty']:
            return fail('Production checkout is not clean main; reconcile it in Git first', state)
        if request['commit'] != state['available']:
            return fail('Origin main moved after the request; review the new commit and request again', state)
        if state['current'] == state['available']:
            return fail('This commit is already running', state)
        try:
            git(app, 'merge', '--ff-only', state['available'])
        except subprocess.CalledProcessError as error:
            return fail('Fast-forward failed: ' + (error.stderr or '').strip()[:200], state)
        return run_release(app, data, release_command, base, state, previous, log_dir)


def fallback_state(app):
    try:
        return source_state(app, fetch=False)
    except subprocess.CalledProcessError:
        return {'current': '', 'available': '', 'pending': [], 'dirty': False, 'branch': ''}


def run_release(app, data, release_command, base, state, previous, log_dir):
    log_dir = Path(log_dir)
    log_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    stage = 'starting'
    run = {**base, 'result': None, 'stage': stage, 'message': 'Release started'}
    publish(data, previous, state, run)
    with open(log_dir / 'last-release.log', 'w') as log:
        process = subprocess.Popen(release_command, cwd=str(app), stdout=subprocess.PIPE,
                                   stderr=subprocess.STDOUT, text=True)
        with process.stdout as output:
            for line in output:
                log.write(line)
                log.flush()
                match = STAGE_RE.match(line)
                if match:
                    stage = match.group(1)[:60]
                    publish(data, previous, state, {**run, 'stage': stage})
        code = process.wait()
    finished = iso(utc_now())
    try:
        after = source_state(app, fetch=False)
    except subprocess.CalledProcessError:
        after = state
    if code == 0:
        run = {**base, 'finishedAt': finished, 'result': 'succeeded', 'stage': None,
               'message': 'Release verified'}
    else:
        run = {**base, 'finishedAt': finished, 'result': 'failed', 'stage': stage,
               'message': 'Release stopped at "%s" (exit %d). Production keeps the previous verified image; '
                          'see %s on the server.' % (stage, code, log_dir / 'last-release.log')}
    publish(data, previous, after, run)
    return 0 if code == 0 else 1


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('action', choices=['check', 'apply'])
    parser.add_argument('--app', type=Path, default=APP)
    args = parser.parse_args(argv)
    if os.geteuid() != 0:
        raise SystemExit('Run as root')
    data = args.app / 'data'
    if args.action == 'check':
        return check(args.app, data)
    return apply(args.app, data, ['python3', str(args.app / 'deploy/release.py')])


if __name__ == '__main__':
    sys.exit(main())
