#!/usr/bin/env python3
"""Install reviewed GitHub orchestration from committed Git objects, not source copies."""
import argparse
import fcntl
import importlib.util
import json
import os
from pathlib import Path
import pwd
import re
import subprocess

APP = Path('/opt/arenaturka-astro')
BARE = Path('/opt/arenaturka-astro.git')
SOURCE = 'git@github.com:huseyinemanet/arenaturka-astro.git'
CONFIG = Path('/root/.config/arenaturka-github-read')
SSH = ('ssh -F /dev/null -i ' + str(CONFIG / 'id_ed25519') +
       ' -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes'
       ' -o UserKnownHostsFile=' + str(CONFIG / 'known_hosts') + ' -o ConnectTimeout=15')


def command(*args):
    return subprocess.check_output([str(a) for a in args], text=True).strip()


def put(path, data, mode):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + '.install-tmp')
    temporary.write_bytes(data)
    temporary.chmod(mode)
    temporary.replace(path)


def install(commit, public_key):
    if os.geteuid() != 0 or not re.fullmatch('[0-9a-f]{40}', commit):
        raise RuntimeError('Root and an exact reviewed commit are required')
    if not re.fullmatch(r'ssh-ed25519 [A-Za-z0-9+/=]+(?: [^\r\n]+)?\n?', public_key):
        raise RuntimeError('Invalid restricted runner public key')
    for filename in ('id_ed25519', 'known_hosts'):
        if not (CONFIG / filename).is_file():
            raise RuntimeError('Read-only GitHub credentials must be installed first')
    env = dict(os.environ, GIT_SSH_COMMAND=SSH)
    remote = subprocess.check_output(['git', 'ls-remote', '--exit-code', SOURCE, 'refs/heads/main'], env=env, text=True).split()[0]
    if remote != commit:
        raise RuntimeError('Reviewed commit is not current GitHub main')
    # Avoid changing direction while the old push service is still running.
    subprocess.run(['systemctl', 'disable', '--now', 'arenaturka-github-copy.timer'], check=True)
    subprocess.run(['systemctl', 'stop', 'arenaturka-github-copy.service'], check=True)
    with open('/tmp/arenaturka-deployment.lock', 'a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if command('git', '-C', APP, 'status', '--porcelain', '--untracked-files=all'):
            raise RuntimeError('Production has concurrent edits; refusing installation')
        if command('git', '-C', APP, 'symbolic-ref', '--short', 'HEAD') != 'main':
            raise RuntimeError('Production must be on main')
        command('git', '-C', BARE, 'merge-base', '--is-ancestor', command('git', '-C', APP, 'rev-parse', 'HEAD'), commit)
        hook = BARE / 'hooks/pre-receive'
        hook_bytes = subprocess.check_output(['git', '-C', str(BARE), 'show', commit + ':deploy/server-replica-pre-receive'])
        if hook.exists() and hook.read_bytes() != hook_bytes:
            raise RuntimeError('Existing receive hook must be reconciled')
        for source, target, mode in (
            ('deploy/github-release.py', '/usr/local/lib/arenaturka/github-release.py', 0o700),
            ('deploy/github-verification.py', '/usr/local/lib/arenaturka/github-verification.py', 0o700),
            ('deploy/github-backup.py', '/usr/local/lib/arenaturka/github-backup.py', 0o700),
            ('deploy/arenaturka-github-backup.service', '/etc/systemd/system/arenaturka-github-backup.service', 0o644),
            ('deploy/arenaturka-github-backup.timer', '/etc/systemd/system/arenaturka-github-backup.timer', 0o644),
            ('deploy/run-arenaturka_release.mount', '/etc/systemd/system/run-arenaturka_release.mount', 0o644),
            ('deploy/drive-backup.py', '/usr/local/sbin/arenaturka-drive-backup', 0o700)):
            content = subprocess.check_output(['git', '-C', str(BARE), 'show', commit + ':' + source])
            put(target, content, mode)
        try:
            account = pwd.getpwnam('arena-release')
            if account.pw_dir != '/var/lib/arenaturka-release':
                raise RuntimeError('Unexpected existing release account')
        except KeyError:
            subprocess.run(['useradd', '--system', '--create-home', '--home-dir', '/var/lib/arenaturka-release', '--shell', '/bin/sh', 'arena-release'], check=True)
        home = Path('/var/lib/arenaturka-release')
        home.chmod(0o755); os.chown(home, 0, 0)
        key_line = 'restrict,command="sudo -n /usr/bin/python3 /usr/local/lib/arenaturka/github-release.py" ' + public_key.strip() + '\n'
        put(home / '.ssh/authorized_keys', key_line.encode(), 0o644)
        (home / '.ssh').chmod(0o755); os.chown(home / '.ssh', 0, 0)
        sudoers = Path('/etc/sudoers.d/arenaturka-github-release')
        put(sudoers, b'arena-release ALL=(root) NOPASSWD: /usr/bin/python3 /usr/local/lib/arenaturka/github-release.py\n', 0o440)
        subprocess.run(['visudo', '-cf', str(sudoers)], check=True)
        subprocess.run(['sshd', '-t'], check=True)
        # No SSH daemon configuration/restart is necessary: only this key is forced.
        for repository in (APP, BARE):
            command('git', '-C', repository, 'config', 'remote.origin.url', SOURCE)
            command('git', '-C', repository, 'config', 'core.sshCommand', SSH)
        command('git', '-C', APP, 'fetch', '--atomic', 'origin', 'refs/heads/main:refs/remotes/origin/main')
        if command('git', '-C', APP, 'rev-parse', 'origin/main') != commit:
            raise RuntimeError('Main changed during installation; retry with reviewed source')
        command('git', '-C', APP, 'merge', '--ff-only', commit)
        put(hook, hook_bytes, 0o755)
        spec = importlib.util.spec_from_file_location('replica', '/usr/local/lib/arenaturka/github-backup.py')
        replica = importlib.util.module_from_spec(spec); spec.loader.exec_module(replica)
        refs = replica.synchronize(env=replica.environment())
        put(CONFIG / 'migration.json', json.dumps({'commit': commit, 'canonical': SOURCE, 'server_repository': 'read-only recovery copy', 'refs': refs}, indent=2).encode(), 0o600)
        subprocess.run(['systemd-analyze', 'verify', '/etc/systemd/system/arenaturka-github-backup.service', '/etc/systemd/system/arenaturka-github-backup.timer', '/etc/systemd/system/run-arenaturka_release.mount'], check=True)
        subprocess.run(['systemctl', 'daemon-reload'], check=True)
        subprocess.run(['systemctl', 'enable', '--now', 'run-arenaturka_release.mount'], check=True)
        subprocess.run(['systemctl', 'enable', '--now', 'arenaturka-github-backup.timer'], check=True)
        print('Installed GitHub authority, restricted release gateway and recovery timer. No application release was started.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--commit', required=True)
    parser.add_argument('--runner-public-key', type=Path, required=True)
    args = parser.parse_args()
    install(args.commit, args.runner_public_key.read_text())
