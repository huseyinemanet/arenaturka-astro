#!/usr/bin/env python3
"""Encrypted offsite recovery snapshots. No persistent server backup archives.

Only a verified remote round trip can promote a snapshot or authorize retention.
All command output is captured: credentials and private filenames never enter logs.
"""
from contextlib import contextmanager
import argparse
import fcntl
import hashlib
import json
import os
import re
from pathlib import Path
import shlex
import shutil
import signal
import socket
import smtplib
import sqlite3
import ssl
import stat
import subprocess
import tempfile
import time
import uuid
from datetime import datetime, timezone
from email.message import EmailMessage
from zoneinfo import ZoneInfo

ZONE = ZoneInfo('Europe/Istanbul')
HOST = 'arenaturka'
TAG = 'arenaturka-recovery-v1'
APP = Path('/opt/arenaturka-astro')
CONFIG = Path('/root/.config/arenaturka-drive-backup')
STATE = Path('/var/lib/arenaturka-drive-backup')
RAM = Path('/run/arenaturka_drive_backup')
DEPLOY_LOCK = Path('/tmp/arenaturka-deployment.lock')
MEDIA = Path('app/data/media')
BARE = Path('/opt/arenaturka-astro.git')
SKIP = {'.cache', '__pycache__', 'node_modules', 'dist', '.astro', '.DS_Store'}


class BackupError(RuntimeError):
    pass


@contextmanager
def connection(*args, **kwargs):
    db = sqlite3.connect(*args, **kwargs)
    try:
        with db:
            yield db
    finally:
        db.close()


def run(args, **kw):
    result = subprocess.run([str(a) for a in args], stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE, timeout=kw.pop('timeout', 1800), **kw)
    if result.returncode:
        # Do not include command arguments, stderr, tokens, or private filenames.
        raise BackupError('command_failed:' + Path(str(args[0])).name)
    return result.stdout


def atomic_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    tmp = path.with_suffix('.pending')
    with tmp.open('w') as f:
        os.chmod(tmp, 0o600)
        json.dump(value, f, sort_keys=True)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def read_json(path, default=None):
    return json.loads(path.read_text()) if path.exists() else ({} if default is None else default)


def sha(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def now():
    return datetime.now(timezone.utc)


def day(value):
    return datetime.fromisoformat(value.replace('Z', '+00:00')).astimezone(ZONE).date().isoformat()


def retention_ids(snapshots):
    """Seven different successful local dates, independent of path/tag grouping."""
    verified = [s for s in snapshots if s.get('hostname') == HOST and
                TAG in s.get('tags', []) and 'verified' in s.get('tags', [])]
    keep, dates, remove = [], set(), []
    for s in sorted(verified, key=lambda s: s['time'], reverse=True):
        d = day(s['time'])
        if d not in dates and len(dates) < 7:
            keep.append(s['id'])
            dates.add(d)
        else:
            remove.append(s['id'])
    return keep, remove


def record(path):
    st = path.lstat()
    result = {'mode': stat.S_IMODE(st.st_mode), 'uid': st.st_uid, 'gid': st.st_gid}
    if path.is_symlink():
        result.update(type='symlink', target=os.readlink(path))
    elif path.is_file():
        result.update(type='file', size=st.st_size, sha256=sha(path))
    elif path.is_dir():
        result.update(type='directory')
    else:
        raise BackupError('unsupported_file_type')
    return result


def entries(root):
    # rglob does not descend symlink directories.
    return {str(p.relative_to(root)): record(p) for p in sorted(root.rglob('*'))
            if p.name != 'backup-manifest.json' or p.parent != root}


def verify(root):
    root = Path(root)
    manifest = read_json(root / 'backup-manifest.json')
    if manifest.get('format') != TAG:
        raise BackupError('manifest_format')
    actual = entries(root)
    if actual.keys() != manifest['entries'].keys():
        raise BackupError('manifest_files')
    for name, expected in manifest['entries'].items():
        # uid/gid are restored by root using the manifest; Mac ownership differs.
        for key in ('type', 'sha256', 'size', 'target') + (() if expected['type'] == 'symlink' else ('mode',)):
            if actual[name].get(key) != expected.get(key):
                raise BackupError('manifest_mismatch')
    dbpath = root / 'app/data/arena.sqlite'
    if dbpath.is_symlink():
        raise BackupError('database_symlink')
    with connection(dbpath.as_uri() + '?mode=ro&immutable=1', uri=True) as db:
        if db.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
            raise BackupError('sqlite_integrity')
        if db.execute('PRAGMA foreign_key_check').fetchall():
            raise BackupError('sqlite_foreign_keys')
        for filename, digest in db.execute('SELECT filename,sha256 FROM media'):
            if Path(filename).name != filename:
                raise BackupError('media_path')
            p = root / 'app/data/media' / filename
            if p.is_symlink() or not p.is_file() or sha(p) != digest:
                raise BackupError('media_integrity')
        counts = {t: db.execute('SELECT count(*) FROM ' + t).fetchone()[0]
                  for t in ('posts', 'comments', 'guest_comments', 'members', 'categories', 'tags')}
    if counts != manifest['counts']:
        raise BackupError('sqlite_counts')
    return {'files': len(actual), 'counts': counts, 'created_at': manifest['created_at']}


def git_command(repository, *args):
    # Trust only our two explicit recovery sources, independent of service HOME.
    return ['git', '-c', 'safe.directory=' + str(repository), '-C', repository, *args]


def mount_paths():
    info = Path('/proc/self/mountinfo')
    if not info.exists():
        return set()
    return {Path(re.sub(r'\\([0-7]{3})', lambda m: chr(int(m[1], 8)), line.split()[4]))
            for line in info.read_text().splitlines()}


def is_mounted(path):
    # ismount alone misses bind mounts whose source is on the same filesystem.
    return path.is_mount() or path in mount_paths()


@contextmanager
def mounted_media(root):
    source = APP / 'data/media'
    target = root / MEDIA
    if source.is_symlink() or not source.is_dir():
        raise BackupError('media_source_directory')
    target.mkdir(parents=True)
    run(['mount', '--bind', source, target])
    try:
        run(['mount', '-o', 'remount,bind,ro,nosuid,nodev,noexec', target])
        yield
    finally:
        # Never remove a staging tree while a source directory is still mounted.
        run(['umount', target])


def restore_batches(expected, limit=128 * 1024**2):
    # Ancestor directories accompany restored leaves automatically. Explicitly
    # select empty directories too; never select a nonempty directory subtree.
    parents = {str(parent) for name in expected for parent in Path(name).parents}
    batch, size, argument_bytes = [], 0, 0
    for name, row in sorted(expected.items()):
        if row['type'] == 'directory' and name in parents:
            continue
        amount = row.get('size', 0)
        if amount > 512 * 1024**2:
            raise BackupError('restore_file_too_large')
        if batch and (size + amount > limit or len(batch) >= 1000 or argument_bytes + len(name.encode()) * 2 + 32 > 65536):
            yield batch
            batch, size, argument_bytes = [], 0, 0
        batch.append(name)
        size += amount
        argument_bytes += len(name.encode()) * 2 + 32
    if batch:
        yield batch


def verify_records(actual, manifest, dbpath):
    """Validate hashes from all downloaded batches against one captured manifest."""
    if not manifest or manifest.get('format') != TAG or actual.keys() != manifest['entries'].keys():
        raise BackupError('manifest_files')
    for name, expected in manifest['entries'].items():
        for key in ('type', 'sha256', 'size', 'target') + (() if expected['type'] == 'symlink' else ('mode',)):
            if actual[name].get(key) != expected.get(key):
                raise BackupError('manifest_mismatch')
    if not dbpath.is_file():
        raise BackupError('database_missing')
    with connection(dbpath.as_uri() + '?mode=ro&immutable=1', uri=True) as db:
        if db.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
            raise BackupError('sqlite_integrity')
        if db.execute('PRAGMA foreign_key_check').fetchall():
            raise BackupError('sqlite_foreign_keys')
        for filename, digest in db.execute('SELECT filename,sha256 FROM media'):
            row = actual.get(str(MEDIA / filename), {})
            if Path(filename).name != filename or row.get('type') != 'file' or row.get('sha256') != digest:
                raise BackupError('media_integrity')
        counts = {t: db.execute('SELECT count(*) FROM ' + t).fetchone()[0]
                  for t in ('posts', 'comments', 'guest_comments', 'members', 'categories', 'tags')}
    if counts != manifest['counts']:
        raise BackupError('sqlite_counts')
    print(json.dumps({'phase': 'download_verified', 'files': len(actual),
                      'downloaded_bytes': sum(row.get('size', 0) for row in actual.values()),
                      'retained_bytes': dbpath.stat().st_size}), flush=True)
    return {'files': len(actual), 'counts': counts, 'created_at': manifest['created_at']}


def verify_recovery_source(app=APP, repository=Path('/opt/arenaturka-astro.git')):
    """Never promote a bundle that cannot recover the captured checkout revision."""
    commit = run(git_command(app, 'rev-parse', 'HEAD')).decode().strip()
    run(git_command(repository, 'merge-base', '--is-ancestor', commit, 'refs/heads/main'))
    return commit


def copy_item(source, target, original_owners=None, root=None):
    target.parent.mkdir(parents=True, exist_ok=True)
    if source.is_symlink():
        target.symlink_to(os.readlink(source))
    elif source.is_dir():
        target.mkdir(exist_ok=True)
        for child in sorted(source.iterdir()):
            if child.name not in SKIP and not child.name.startswith('._'):
                copy_item(child, target / child.name, original_owners, root)
        shutil.copystat(source, target, follow_symlinks=False)
    elif source.is_file():
        before = source.stat()
        shutil.copy2(source, target)
        after = source.stat()
        if (before.st_size, before.st_mtime_ns, before.st_ino) != (after.st_size, after.st_mtime_ns, after.st_ino):
            raise BackupError('source_changed_retry')
    else:
        raise BackupError('unsupported_source')
    # Keep temporary RAM files owned by the backup process, not login users.
    # Original ownership is stored separately for deliberate disaster recovery.
    if original_owners is not None:
        st = source.lstat()
        original_owners[str(target.relative_to(root))] = {'uid': st.st_uid, 'gid': st.st_gid}


def sqlite_copy(source, dest):
    deadline = time.monotonic() + 90
    def progress(*_):
        if time.monotonic() > deadline:
            raise BackupError('sqlite_backup_deadline')
    with connection(source.as_uri() + '?mode=ro', uri=True) as src:
        with connection(dest) as out:
            src.backup(out, pages=256, progress=progress, sleep=0.05)
            # The live DB uses WAL. Make this isolated snapshot standalone so
            # verification never creates mutable WAL/SHM files beside it.
            if out.execute('PRAGMA journal_mode=DELETE').fetchone()[0] != 'delete':
                raise BackupError('snapshot_journal_mode')
    original = source.stat()
    dest.chmod(stat.S_IMODE(original.st_mode))


def prepare(root):
    owners = {}
    def copy(source, target):
        copy_item(source, target, owners, root)
    app = root / 'app'
    app.mkdir(parents=True, exist_ok=True)
    # Deployment lock is held by caller. Preserve the actual checkout, including
    # private/ignored configuration, but never dependencies or generated builds.
    for p in sorted(APP.iterdir()):
        if p.name not in SKIP | {'data', '.git'}:
            copy(p, app / p.name)
    data = app / 'data'
    data.mkdir(exist_ok=True)
    for original, target in ((APP, app), (APP / 'data', data), (APP / 'data/arena.sqlite', data / 'arena.sqlite')):
        st = original.stat()
        owners[str(target.relative_to(root))] = {'uid': st.st_uid, 'gid': st.st_gid}
    sqlite_copy(APP / 'data/arena.sqlite', data / 'arena.sqlite')
    for p in sorted((APP / 'data').iterdir()):
        if p.name == 'media' and is_mounted(data / 'media'):
            continue
        if p.name not in {'arena.sqlite', 'arena.sqlite-wal', 'arena.sqlite-shm'} and p.name not in SKIP:
            copy(p, data / p.name)
    host = root / 'host'
    for name in ('etc', 'home', 'root/.ssh', 'root/.config', 'root/.docker',
                 'root/.gitconfig', 'root/.bashrc', 'root/.profile', 'usr/local',
                 'var/spool/cron', 'var/lib/letsencrypt', 'var/lib/arenaturka-release'):
        source = Path('/') / name
        if source.exists():
            copy(source, host / name)
    verify_recovery_source()
    run(git_command(BARE, 'bundle', 'create', root / 'source.bundle', '--all'))
    run(git_command(BARE, 'bundle', 'verify', root / 'source.bundle'))
    copy(Path('/opt/arenaturka-astro.git/config'), root / 'git-server-config')
    copy(Path('/opt/arenaturka-astro.git/hooks'), root / 'git-server-hooks')
    inventories = {
        'packages.txt': ['dpkg-query', '-W'],
        'services.txt': ['systemctl', 'list-unit-files', '--no-pager'],
        'mounts.json': ['findmnt', '--json'],
        'images.json': ['docker', 'image', 'ls', '--no-trunc', '--format', '{{json .}}'],
        'source-commit.txt': git_command(APP, 'rev-parse', 'HEAD'),
    }
    for filename, command in inventories.items():
        (root / filename).write_bytes(run(command))
    with connection(data / 'arena.sqlite') as db:
        counts = {t: db.execute('SELECT count(*) FROM ' + t).fetchone()[0]
                  for t in ('posts', 'comments', 'guest_comments', 'members', 'categories', 'tags')}
    manifest_entries = entries(root)
    for name, ownership in owners.items():
        manifest_entries[name].update(ownership)
    atomic_json(root / 'backup-manifest.json', {'format': TAG, 'created_at': now().isoformat(),
                                              'counts': counts, 'entries': manifest_entries})
    return verify(root)


class Repository:
    def __init__(self, config=CONFIG):
        self.config = config
        self.cache = RAM / 'cache' if config == CONFIG else config / 'cache'
        self.settings = read_json(config / 'repository.json')
        if not self.settings.get('repository_id') or not self.settings.get('repository'):
            raise BackupError('repository_not_enrolled')

    def environment(self):
        env = {key: os.environ[key] for key in ('PATH', 'HOME', 'LANG', 'TMPDIR', 'SSL_CERT_FILE', 'SSL_CERT_DIR') if key in os.environ}
        env.update(RESTIC_PASSWORD_FILE=str(self.config / 'password'),
                   RESTIC_REPOSITORY=self.settings['repository'],
                   RCLONE_CONFIG=str(self.config / 'rclone.conf'),
                   RCLONE_DRIVE_USE_TRASH='false', RCLONE_RETRIES='3',
                   RCLONE_LOW_LEVEL_RETRIES='5', RCLONE_TIMEOUT='2m')
        self.cache.mkdir(mode=0o700, parents=True, exist_ok=True)
        # Bound Go workers and metadata memory independently of archive size.
        env.update(GOMAXPROCS='2', GOMEMLIMIT='256MiB')
        return env

    def call(self, *args, cwd=None):
        return run(['restic', '--cache-dir', self.cache, *args], env=self.environment(), cwd=cwd, timeout=7200)

    def verify_download(self, sid, target):
        # Restic restore groups reads by pack; dump's serial per-blob requests are
        # prohibitively slow over Drive. Keep bounded batches, never a full copy.
        manifest_bytes = self.call('dump', sid, '/recovery/backup-manifest.json')
        if len(manifest_bytes) > 32 * 1024**2:
            raise BackupError('manifest_format')
        manifest = json.loads(manifest_bytes)
        expected = manifest.get('entries', {})
        if manifest.get('format') != TAG or not expected:
            raise BackupError('manifest_format')
        for name, row in expected.items():
            path = Path(name)
            if path.is_absolute() or '..' in path.parts or path.as_posix() != name or '\n' in name or '\r' in name:
                raise BackupError('archive_path')
            if row['type'] not in ('file', 'directory', 'symlink'):
                raise BackupError('archive_file_type')
        listed = {}
        for line in self.call('ls', '--json', '--recursive', sid, '/recovery').splitlines():
            row = json.loads(line)
            if row.get('struct_type') != 'node' or row.get('path') == '/recovery':
                continue
            name = row['path'].removeprefix('/recovery/')
            if name == 'backup-manifest.json':
                continue
            listed[name] = row['type']
            if row['type'] == 'file' and row.get('size') != expected.get(name, {}).get('size'):
                raise BackupError('manifest_mismatch')
        kinds = {'file': 'file', 'directory': 'dir', 'symlink': 'symlink'}
        if listed != {name: kinds[row['type']] for name, row in expected.items()}:
            raise BackupError('manifest_files')
        target.mkdir(parents=True, exist_ok=True)
        actual = {}
        dbpath = target / 'arena.sqlite'
        for number, names in enumerate(restore_batches(expected), 1):
            batch = target / 'batch'
            # Go filepath.Match patterns, anchored at snapshot root; quote all
            # metacharacters so unrelated paths cannot enter a bounded batch.
            includes = []
            for name in names:
                includes.extend(['--include', '/recovery/' + re.sub(r'([\\*?\[\]])', r'\\\1', name)])
            self.call('restore', sid, '--target', batch, *includes)
            restored = entries(batch / 'recovery')
            for name, row in restored.items():
                if name not in expected:
                    raise BackupError('manifest_files')
                for key in ('type', 'sha256', 'size', 'target') + (() if row['type'] == 'symlink' else ('mode',)):
                    if row.get(key) != expected[name].get(key):
                        raise BackupError('manifest_mismatch')
                if name in actual and actual[name] != row:
                    raise BackupError('manifest_mismatch')
                actual[name] = row
            database = batch / 'recovery/app/data/arena.sqlite'
            if database.is_file() and not database.is_symlink():
                database.replace(dbpath)
            remove_staging(batch)
            print(json.dumps({'phase': 'download_batch', 'batch': number, 'verified_entries': len(actual)}), flush=True)
        return verify_records(actual, manifest, dbpath)

    def check_identity(self):
        config = json.loads(self.call('cat', 'config'))
        if config['id'] != self.settings['repository_id']:
            raise BackupError('repository_identity_changed')

    def clear_dead_local_locks(self):
        # Never force unlock. Only run the normal stale-lock cleanup after every
        # observed lock belongs to a vanished process on this same host/user.
        ids = self.call('list', 'locks').decode().split()
        if not ids:
            return
        for lock_id in ids:
            lock = json.loads(self.call('cat', 'lock', lock_id))
            # Restic serializes UID 0 with omitempty (internal/restic/lock.go).
            if lock.get('hostname') != socket.gethostname() or lock.get('uid', 0) != os.geteuid():
                return
            pid = lock.get('pid')
            if not isinstance(pid, int) or pid <= 1:
                return
            try:
                os.kill(pid, 0)
                return
            except ProcessLookupError:
                pass
            except PermissionError:
                return
        self.call('unlock')

    def snapshots(self):
        return json.loads(self.call('snapshots', '--json', '--host', HOST, '--tag', TAG))

    def verified(self):
        return [s for s in self.snapshots() if 'verified' in s.get('tags', [])]

    def promote(self, sid):
        self.call('tag', '--add', 'verified', '--remove', 'pending', sid)

    def apply_retention(self):
        self.check_identity()
        self.call('check')
        snapshots = self.snapshots()
        keep, remove = retention_ids(snapshots)
        if not keep:
            raise BackupError('no_verified_snapshot')
        if remove:
            self.call('forget', *remove)
        # Unverified attempts are only removed after a verified new backup.
        pending = [s['id'] for s in snapshots if 'pending' in s.get('tags', [])]
        if pending:
            self.call('forget', *pending)
        self.call('prune')
        self.call('check')


def reserve_ram():
    if run(['findmnt', '-n', '-o', 'FSTYPE', '--mountpoint', RAM]).strip() != b'tmpfs':
        raise BackupError('ram_mount_required')
    # Media is a read-only bind mount, never copied. Download verification retains
    # SQLite and one bounded batch; reserve scratch/cache and host headroom.
    size = int(run(['du', '-sb', '--exclude=media', '--exclude=arena.sqlite-wal', '--exclude=arena.sqlite-shm', APP / 'data']).split()[0])
    required = size + (320 + 256) * 1024**2
    available = int(next(line.split()[1] for line in Path('/proc/meminfo').read_text().splitlines()
                         if line.startswith('MemAvailable:'))) * 1024
    free = shutil.disk_usage(RAM).free
    print(json.dumps({'phase': 'capacity', 'required_bytes': required,
                      'staging_free_bytes': free, 'host_available_bytes': available}), flush=True)
    if free < required or available < required + 256 * 1024**2:
        raise BackupError('insufficient_ram')


def remove_staging(root):
    # Refuse cleanup across any mount, including one left after a failed unmount.
    if any(path == root or root in path.parents for path in mount_paths()):
        raise BackupError('staging_still_mounted')
    for parent, dirs, _ in os.walk(root, followlinks=False):
        if Path(parent).is_mount() or any((Path(parent) / d).is_mount() for d in dirs):
            raise BackupError('staging_still_mounted')
    shutil.rmtree(root)


@contextmanager
def staging_directory():
    path = Path(tempfile.mkdtemp(prefix='run-', dir=RAM))
    try:
        yield path
    finally:
        remove_staging(path)


def clear_staging(root):
    for child in root.iterdir():
        if child == root / 'app':
            for sub in child.iterdir():
                if sub == root / 'app/data':
                    for data in sub.iterdir():
                        if data != root / MEDIA:
                            if data.is_dir() and not data.is_symlink(): shutil.rmtree(data)
                            else: data.unlink()
                elif sub.is_dir() and not sub.is_symlink(): shutil.rmtree(sub)
                else: sub.unlink()
        elif child.is_dir() and not child.is_symlink(): shutil.rmtree(child)
        else: child.unlink()


def backup(repo, preserve_history=False):
    repo.check_identity()
    repo.clear_dead_local_locks()
    today = now().astimezone(ZONE).date().isoformat()
    existing = repo.verified()
    if any(day(s['time']) == today for s in existing):
        # Reconcile a crash after promotion, before local status/retention.
        newest = max(existing, key=lambda s: s['time'])
        if not preserve_history:
            repo.apply_retention()
        return {'snapshot': newest['id'], 'success_at': newest['time'], 'unchanged': True, 'verified_at': now().isoformat()}
    RAM.mkdir(mode=0o700, parents=True, exist_ok=True)
    # Exclusive service lock is already held; only our own stale RAM work is removed.
    for old in RAM.glob('run-*'):
        if old.is_dir() and not old.is_symlink():
            remove_staging(old)
    reserve_ram()
    with staging_directory() as temp:
        temp = Path(temp)
        root = temp / 'recovery'
        root.mkdir()
        with mounted_media(root):
            with DEPLOY_LOCK.open('a') as lock:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                for attempt in range(3):
                    try:
                        print(json.dumps({'phase':'prepare','attempt':attempt+1}),flush=True)
                        prepared = prepare(root)
                        break
                    except BackupError as error:
                        if str(error) not in ('source_changed_retry','media_integrity') or attempt == 2:
                            raise
                        clear_staging(root)
                        time.sleep(1)
            # A stable relative path prevents new retention groups each day.
            marker = 'run-' + uuid.uuid4().hex
            print(json.dumps({'phase':'upload','files':prepared['files']}),flush=True)
            repo.call('backup', '--json', '--host', HOST, '--tag', TAG, '--tag', 'pending',
                      '--tag', marker, 'recovery', cwd=temp)
            matches = [s for s in repo.snapshots() if marker in s.get('tags', [])]
            if len(matches) != 1:
                raise BackupError('snapshot_not_unique')
            sid = matches[0]['id']
        remove_staging(root)
        target = temp / 'restored'
        print(json.dumps({'phase':'download_verify'}),flush=True)
        restored = repo.verify_download(sid, target)
        if restored != prepared:
            raise BackupError('roundtrip_mismatch')
        repo.call('check')
        print(json.dumps({'phase':'promote_verified'}),flush=True)
        repo.promote(sid)
        promoted = [s for s in repo.verified() if marker in s.get('tags', [])]
        if len(promoted) != 1:
            raise BackupError('promotion_failed')
        result = {'snapshot': promoted[0]['id'], 'success_at': promoted[0]['time'],
                  'verified_at': now().isoformat(), 'files': restored['files'], 'counts': restored['counts']}
        # Persist verification before pruning; pruning failure still raises an alert.
        atomic_json(STATE / 'last-success.json', result)
        if not preserve_history:
            repo.apply_retention()
        return result


def mail_config():
    result = {}
    for line in (APP / '.member-mail.env').read_text().splitlines():
        line = line.strip()
        if not line or line.startswith('#') or '=' not in line:
            continue
        key, value = line.removeprefix('export ').split('=', 1)
        if key.startswith('SMTP_'):
            parts = shlex.split(value, comments=True)
            result[key] = parts[0] if parts else ''
    return result


def notify(kind):
    # Separate host notification process; never pass SMTP secrets to restic/rclone.
    cfg = mail_config()
    message = EmailMessage()
    message['From'] = cfg['SMTP_FROM']
    message['To'] = 'hsynemanet@gmail.com'
    message['Subject'] = 'ArenaTurka Drive backup: ' + kind
    message.set_content('ArenaTurka Google Drive backup status: ' + kind +
                        '\nTime: ' + now().astimezone(ZONE).isoformat() +
                        '\nInspect: sudo journalctl -u arenaturka-drive-backup.service\n')
    port = int(cfg.get('SMTP_PORT', '587'))
    if port == 465:
        transport = smtplib.SMTP_SSL(cfg['SMTP_HOST'], port, timeout=20, context=ssl.create_default_context())
    else:
        transport = smtplib.SMTP(cfg['SMTP_HOST'], port, timeout=20)
        transport.starttls(context=ssl.create_default_context())
    with transport:
        transport.login(cfg['SMTP_USER'], cfg['SMTP_PASSWORD'])
        transport.send_message(message)


def alert(kind):
    status = read_json(STATE / 'alert.json')
    if status.get('kind') == kind and status.get('sent'):
        return
    atomic_json(STATE / 'alert.json', {'kind': kind, 'sent': False})
    notify(kind)
    atomic_json(STATE / 'alert.json', {'kind': kind, 'sent': True})


def watch():
    success = read_json(STATE / 'last-success.json')
    fault = read_json(STATE / 'failure-backup.json')
    check_fault = read_json(STATE / 'failure-check.json')
    drill_fault = read_json(STATE / 'failure-drill.json')
    drill = read_json(STATE / 'last-drill.json')
    last = success.get('success_at')
    stale = not last or (now() - datetime.fromisoformat(last.replace('Z', '+00:00'))).total_seconds() > 30 * 3600
    if fault.get('active') or check_fault.get('active') or drill_fault.get('active'):
        alert('failed')
    elif stale:
        alert('overdue')
    elif last and (now() - datetime.fromisoformat(drill.get('verified_at', read_json(STATE / 'enrolled.json').get('at', last)).replace('Z', '+00:00'))).total_seconds() > 35 * 86400:
        alert('overdue')
    elif read_json(STATE / 'alert.json').get('kind') in ('failed', 'overdue'):
        alert('recovered')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['backup', 'check', 'watch', 'verify', 'drill-report', 'status'])
    parser.add_argument('--target', type=Path)
    parser.add_argument('--preserve-history', action='store_true',
                        help='Skip all retention/deletion during a recovery backup')
    args = parser.parse_args()
    os.umask(0o077)
    if args.action == 'verify':
        print(json.dumps(verify(args.target.resolve())))
        return
    STATE.mkdir(parents=True, exist_ok=True, mode=0o700)
    if args.action == 'drill-report':
        import sys
        report = json.loads(sys.stdin.read(4096))
        if report.get('ok') is True:
            if not isinstance(report.get('snapshot'), str) or len(report['snapshot']) != 64:
                raise BackupError('invalid_drill_report')
            atomic_json(STATE / 'last-drill.json', {'verified_at': now().isoformat(), 'snapshot': report['snapshot']})
        atomic_json(STATE / 'failure-drill.json', {'active': report.get('ok') is not True, 'at': now().isoformat()})
        return
    lockpath = STATE / ('watch.lock' if args.action == 'watch' else 'backup.lock')
    with lockpath.open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return
        if args.action == 'watch':
            try:
                watch()
            except Exception:
                print(json.dumps({'ok': False, 'action': 'watch', 'code': 'notification_failed'}), flush=True)
                raise SystemExit(1) from None
            return
        try:
            if run(['findmnt', '-n', '-o', 'FSTYPE', '--mountpoint', RAM]).strip() != b'tmpfs':
                raise BackupError('ram_mount_required')
            repo = Repository()
            if args.action == 'check':
                repo.check_identity()
                repo.clear_dead_local_locks()
                repo.call('check', '--read-data')
                atomic_json(STATE / 'last-check.json', {'success_at': now().isoformat()})
            elif args.action == 'status':
                repo.check_identity()
            else:
                result = backup(repo, preserve_history=args.preserve_history)
                atomic_json(STATE / 'last-success.json', result)
            # Read remote metadata only after successful work; never publish credentials.
            inventory = repo.verified()
            atomic_json(STATE / 'inventory.json', {
                'checked_at': now().isoformat(),
                'snapshots': [{'id': item['id'], 'time': item['time']} for item in inventory]})
            atomic_json(STATE / 'failure-status.json', {'active': False})
            atomic_json(STATE / ('failure-' + args.action + '.json'), {'active': False})
            print(json.dumps({'ok': True, 'action': args.action}))
        except BaseException as error:
            atomic_json(STATE / ('failure-' + args.action + '.json'), {'active': True, 'at': now().isoformat(),
                                               'code': str(error) if isinstance(error, BackupError) else type(error).__name__, 'action': args.action})
            print(json.dumps({'ok': False, 'code': str(error) if isinstance(error, BackupError) else type(error).__name__, 'action': args.action}), flush=True)
            raise SystemExit(1) from None
        finally:
            if 'repo' in locals() and repo.cache.exists():
                shutil.rmtree(repo.cache)


if __name__ == '__main__':
    signal.signal(signal.SIGTERM, lambda *_: (_ for _ in ()).throw(BackupError('terminated')))
    main()
