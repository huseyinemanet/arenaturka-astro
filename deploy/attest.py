#!/usr/bin/env python3
"""Run the full release gates on the developer machine and sign the result.

The signed attestation is bound to the exact release inputs (the same
fingerprint release.py computes) and is stored as a Git note on the commit.
release.py verifies it; without a valid attestation it runs the gates inside
the image build instead, so no gate is ever skipped without proof.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time

sys.path.insert(0, str(Path(__file__).resolve().parent))
import release  # noqa: E402  (shared fingerprint and constants)

NOTES_REF = 'release-attestations'
NAMESPACE = 'arenaturka-release'
GATES = ['test', 'typecheck', 'build:production']


def run(*args, cwd, check=True, capture=False, env=None):
    return subprocess.run(args, cwd=cwd, check=check, text=True, env=env,
                          stdout=subprocess.PIPE if capture else None).stdout


def source_digest(fingerprint):
    return hashlib.sha256(json.dumps(fingerprint, sort_keys=True,
                                     separators=(',', ':')).encode()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument('--key', type=Path, default=Path.home() / '.ssh/id_ed25519')
    parser.add_argument('--no-push', action='store_true')
    args = parser.parse_args()
    root = args.root.resolve()
    pinned = re.search(r'(?m)^FROM node:(\S+?)-', (root / 'Dockerfile').read_text()).group(1)
    node = subprocess.run(['node', '-v'], check=True, text=True,
                          stdout=subprocess.PIPE).stdout.strip()
    if node != 'v' + pinned:
        sys.exit(f'Gates must run on the production Node.js v{pinned}, found {node}. '
                 f'Run: nvm use {pinned}')
    git = lambda *a, **k: run('git', *a, cwd=root, capture=True, **k).strip()
    if git('symbolic-ref', '--short', 'HEAD') != 'main':
        sys.exit('Attest only the main branch')
    if git('status', '--porcelain', '--untracked-files=all'):
        sys.exit('Uncommitted or untracked files; commit and push first')
    commit = git('rev-parse', 'HEAD')
    if git('ls-remote', '--exit-code', 'origin', 'refs/heads/main').split()[0] != commit:
        sys.exit('HEAD is not the canonical origin/main; push first')
    # Installed dependencies must satisfy the lockfile the image will install.
    run('npm', 'ls', '--all', cwd=root, capture=True)
    started = time.time()
    # verify-release creates its own isolated DATA_DIR; the live database is never opened.
    run('node', 'scripts/verify-release.mjs', cwd=root)
    if git('status', '--porcelain', '--untracked-files=all'):
        sys.exit('Release gates modified tracked or untracked files; attestation refused')
    payload = json.dumps({
        'version': 1, 'commit': commit, 'node': node, 'gates': GATES,
        'source_sha256': source_digest(release.fingerprint(root)),
        'platform': sys.platform, 'finished_at': int(time.time()),
        'duration_seconds': round(time.time() - started, 1)}, sort_keys=True, separators=(',', ':'))
    with tempfile.TemporaryDirectory(prefix='arena-attest-') as temporary:
        message = Path(temporary) / 'payload.json'
        message.write_text(payload)
        run('ssh-keygen', '-Y', 'sign', '-q', '-f', str(args.key), '-n', NAMESPACE,
            str(message), cwd=root)
        signature = (Path(temporary) / 'payload.json.sig').read_text()
    note = json.dumps({'payload': payload, 'signature': signature})
    git('notes', '--ref', NOTES_REF, 'add', '-f', '-m', note, commit)
    if not args.no_push:
        git('push', 'origin', f'refs/notes/{NOTES_REF}')
    print(f'ATTESTED {commit} (gates ran {round(time.time() - started)}s on {node})')


if __name__ == '__main__':
    main()
