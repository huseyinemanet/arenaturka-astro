#!/usr/bin/env python3
"""Run on the production host after reviewing/updating its source tree."""
from contextlib import closing
import argparse
from concurrent.futures import ThreadPoolExecutor
import base64
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import runpy
import secrets
import shutil
import ssl
import sqlite3
import subprocess
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import threading
import blue_green as bg

ROOT = Path('/opt/arenaturka-astro')
REPOSITORY = 'arenaturka-astro-web'
CONTAINER = 'arenaturka-astro-web-1'
OWNER = 'ai.arenaturka.application=astro'
# Root-owned trust anchor for release attestations (never inside the repository).
ATTEST_SIGNERS = Path('/etc/arenaturka/release-signers')
ATTEST_NAMESPACE = 'arenaturka-release'
ATTEST_PRINCIPAL = 'release-attestation'
ATTEST_NOTES = 'release-attestations'
ATTEST_GATES = ['test', 'typecheck', 'build:production']
# Python 3.12 creates a default TLS context even for a new HTTP-only opener.
# Load trust roots once, outside timed contention checks; handlers/connections
# remain request-local and certificate/hostname verification stays enabled.
HTTP_TLS_CONTEXT = ssl.create_default_context()
HTTP_TLS_CONTEXT.set_alpn_protocols(['http/1.1'])
HTTP_TLS_CONTEXT.post_handshake_auth = True
INPUTS = ('src', 'public', 'scripts', 'deploy', '.github', 'package.json', 'package-lock.json',
          'astro.config.mjs', 'tsconfig.json', 'Dockerfile', 'Dockerfile.release',
          '.dockerignore', 'Dockerfile.release.dockerignore', 'compose.yaml', '.gitignore',
          'AGENTS.md', 'OPERATIONS.md', 'PERFORMANCE.md', 'REFACTOR_PLAN.md',
          'components.json', 'nginx.conf', 'docs')


# Stage timing only: durations are recorded after each stage and never alter a gate.
LAPS = []
_LAP_CLOCK = [time.monotonic()]
_RELEASE_START = [time.monotonic()]


def lap(name):
    now = time.monotonic()
    LAPS.append({'stage': name, 'seconds': round(now - _LAP_CLOCK[0], 1)})
    _LAP_CLOCK[0] = now
    print('TIMING %-40s %7.1fs' % (name, LAPS[-1]['seconds']), flush=True)


def command(*args, stream=False):
    result = subprocess.run(args, check=True, text=True,
                            stdout=None if stream else subprocess.PIPE)
    return result.stdout.strip() if result.stdout else ''


def inspect(kind, ref):
    return json.loads(command('docker', kind, 'inspect', ref))[0]


def fingerprint(root):
    result = {}
    for name in INPUTS:
        path = root / name
        for item in sorted(path.rglob('*')) if path.is_dir() else [path]:
            if item.is_symlink():
                raise RuntimeError('Build input symlinks are not permitted: ' + str(item))
            if item.is_file() and '__pycache__' not in item.parts and item.name not in ('release-state.json', 'runtime.env', 'os-security-scan.json', '.DS_Store') and not item.name.startswith('._'):
                result[str(item.relative_to(root))] = hashlib.sha256(item.read_bytes()).hexdigest()
    return result


def validate_dockerfiles(root):
    dockerfile = (root / 'Dockerfile').read_text()
    bases = re.findall(r'(?im)^FROM\s+(\S+)', dockerfile)
    if bases != ['node:26.15.1-bookworm-slim', 'node:26.15.1-bookworm-slim']:
        raise RuntimeError('Both stages must start from the official Node base, never a release')
    if (root / 'Dockerfile.release').read_text() != dockerfile:
        raise RuntimeError('Dockerfile.release must match the independent Dockerfile')
    if 'npm ci' not in dockerfile or 'ARG RUN_RELEASE_GATES=1' not in dockerfile \
            or 'npm run verify:release' not in dockerfile:
        raise RuntimeError('Independent dependency installation and full release gates required')
    if 'CMD ["node","scripts/start-production.mjs"]' not in dockerfile:
        raise RuntimeError('Web and worker supervisor is required')
    scripts = json.loads((root / 'package.json').read_text())['scripts']
    if scripts.get('verify:release') != 'node scripts/verify-release.mjs':
        raise RuntimeError('Required release gate runner is missing')


def verify_attestation(root, commit, fingerprint_map, signers=None, owner_uid=0):
    """Return None when the full gates were attested for exactly this source, else the reason.

    Any failure means the image build must run the gates itself; it never
    weakens or skips them.
    """
    signers = Path(signers or ATTEST_SIGNERS)
    try:
        status = signers.stat()
        if status.st_uid != owner_uid or status.st_mode & 0o022:
            return 'signer file must be root-owned and not group/world-writable'
    except OSError:
        return 'no signer file installed'
    # A failed fetch only means the note may be stale; trust comes from the signature.
    subprocess.run(['git', '-C', str(root), 'fetch', '--quiet', 'origin',
                    '+refs/notes/%s:refs/notes/%s' % (ATTEST_NOTES, ATTEST_NOTES)],
                   check=False, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        raw = command('git', '-C', str(root), 'notes', '--ref', ATTEST_NOTES, 'show', commit)
        note = json.loads(raw)
        payload, signature = note['payload'], note['signature']
        info = json.loads(payload)
    except (subprocess.CalledProcessError, KeyError, TypeError, ValueError):
        return 'no readable attestation for this commit'
    with tempfile.TemporaryDirectory(prefix='arena-attest-') as temporary:
        sig = Path(temporary) / 'payload.sig'
        sig.write_text(signature)
        verified = subprocess.run(
            ['ssh-keygen', '-Y', 'verify', '-f', str(signers), '-I', ATTEST_PRINCIPAL,
             '-n', ATTEST_NAMESPACE, '-s', str(sig)],
            input=payload, text=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if verified.returncode:
        return 'attestation signature is not trusted'
    digest = hashlib.sha256(json.dumps(fingerprint_map, sort_keys=True,
                                       separators=(',', ':')).encode()).hexdigest()
    if info.get('version') != 1 or info.get('commit') != commit:
        return 'attestation is for another commit'
    if info.get('source_sha256') != digest:
        return 'attested source differs from the release inputs'
    if info.get('node') != 'v26.15.1':
        return 'attestation did not use the production Node.js version'
    if info.get('gates') != ATTEST_GATES:
        return 'attestation does not cover every required gate'
    return None


def reviewed_commit(root, expected_commit=None):
    """Only clean main at the canonical remote's current main may be released."""
    def git(*args):
        return command('git', '-C', str(root), *args)
    if Path(git('rev-parse', '--show-toplevel')).resolve() != root.resolve():
        raise RuntimeError('Application must be its own Git repository')
    if git('symbolic-ref', '--short', 'HEAD') != 'main':
        raise RuntimeError('Release requires the main branch')
    if git('status', '--porcelain', '--untracked-files=all'):
        raise RuntimeError('Uncommitted or untracked source; commit and push before release')
    commit = git('rev-parse', 'HEAD')
    if expected_commit is not None and commit != expected_commit:
        raise RuntimeError('HEAD differs from the explicitly requested release commit')
    remote = git('ls-remote', '--exit-code', 'origin', 'refs/heads/main').split()[0]
    if remote != commit:
        raise RuntimeError('HEAD differs from canonical origin/main; reconcile before release')
    tracked = set(git('ls-files').splitlines())
    missing = set(fingerprint(root)) - tracked
    if missing:
        raise RuntimeError('Unversioned release inputs: ' + ', '.join(sorted(missing)))
    return commit


SEO = 'arenaturka-astro-seo-1'
WORKERS = {
    'seo': ('160m', ['scripts/opportunity-worker.mjs']),
    'background': ('544m', ['--max-old-space-size=384', '--import', './scripts/load-game-key.mjs', 'scripts/background-worker.mjs']),
    'mail': ('192m', ['scripts/mail-worker.mjs']),
    'payment': ('128m', ['scripts/iyzico-worker.mjs']),
}
WEB_LIMIT = {'all': '1536m', 'seo': '1376m', 'background': '1088m', 'mail': '896m', 'payment': '768m'}
TARGET = 'payment'


def standalone(layout):
    return list(WORKERS)[:list(WEB_LIMIT).index(layout)]


def stages(previous, target):
    layouts = list(WEB_LIMIT)
    return layouts[layouts.index(previous)+1:layouts.index(target)+1] or [target]


def worker_name(role):
    return 'arenaturka-astro-' + role + '-1'



def runtime_config(root):
    content = (root / 'deploy/runtime.env').read_text()
    match = re.fullmatch(r'ARENA_RUNTIME_IMAGE=([A-Za-z0-9_./:@-]+)(?:\nARENA_LAYOUT=(all|seo|background|mail|payment)\nARENA_WEB_MEMORY=(\d+m))?\n?', content)
    if not match or (match[2] and match[3] != WEB_LIMIT[match[2]]):
        raise RuntimeError('Invalid deployment runtime configuration')
    return match[1], match[2] or 'all'


def runtime_image(root):
    return runtime_config(root)[0]


def write_runtime_image(root, image, layout='all'):
    if not re.fullmatch(r'[A-Za-z0-9_./:@-]+', image):
        raise RuntimeError('Invalid image reference')
    config = f'ARENA_RUNTIME_IMAGE={image}\n'
    if layout != 'all':
        config += f'ARENA_LAYOUT={layout}\nARENA_WEB_MEMORY={WEB_LIMIT[layout]}\n'
    atomic_write(root / 'deploy/runtime.env', config)


def atomic_write(path, content):
    temporary = path.with_name(path.name + '.release-tmp')
    temporary.write_text(content)
    os.chmod(temporary, path.stat().st_mode & 0o777 if path.exists() else 0o600)
    os.replace(temporary, path)


def compose_command(root, *args, image_override=None):
    image, layout = runtime_config(root)
    image = image_override or image
    env = dict({k:v for k,v in os.environ.items() if not k.startswith('SMTP_')}, NUCLEO_LICENSE_KEY='unused-with-no-build',
               ARENA_RUNTIME_IMAGE=image, ARENA_LAYOUT=layout, ARENA_WEB_MEMORY=WEB_LIMIT[layout])
    env['ARENA_WEB_SECRET'] = 'runtime_layout' if 'background' in standalone(layout) else 'openai_api_key'
    env['ARENA_GAME_FILTER'] = 'deploy/web-game.env' if 'background' in standalone(layout) else '.igdb.env'
    env['ARENA_MAIL_FILTER'] = 'deploy/web-mail.env' if 'mail' in standalone(layout) else '.member-mail.env'
    subprocess.run(['docker', 'compose', '--env-file', str(root / 'deploy/runtime.env'),
                    '-f', str(root / 'compose.yaml'), *args], cwd=root, env=env, check=True)


def stop_separate_workers(root):
    roles = standalone(runtime_config(root)[1])
    if roles:
        compose_command(root, 'stop', '-t', '45', *roles)
        compose_command(root, 'rm', '-f', *roles)


def compose_up(root):
    compose_command(root, 'up', '-d', '--no-build', '--no-deps', 'web')
    image, layout = runtime_config(root)
    roles = standalone(layout)
    if roles:
        # Web owns migration. Never start the reader before web is ready.
        ready('http://127.0.0.1:14321')
        ready_runtime(CONTAINER)
        compose_command(root, 'up', '-d', '--no-build', '--no-deps', *roles)
        verify_workers(layout, inspect('image', image)['Id'])


def verify_workers(layout, expected):
    for role in standalone(layout):
        if role == 'seo':
            verify_seo(expected)
            continue
        name = worker_name(role)
        info = inspect('container', name)
        if info['Image'] != expected or not info['State']['Running']:
            raise RuntimeError('Unexpected runtime for ' + role)
        ready_runtime(name)


def verify_seo(expected):
    info = inspect('container', SEO)
    if info['Image'] != expected or not info['State']['Running']:
        raise RuntimeError('Unexpected SEO runtime')
    ready_runtime(SEO)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def request(base, path, fields=None, origin=None, cookie='', extra_headers=None):
    headers = {'User-Agent': 'ArenaTurka-Release-Check/1.0'}
    if base.startswith('http://127.0.0.1:'):
        headers.update({'Host': 'arenaturka.com', 'X-Forwarded-Proto': 'https'})
    if origin:
        headers['Origin'] = origin
    if cookie:
        headers['Cookie'] = cookie
    headers.update(extra_headers or {})
    data = fields if isinstance(fields, bytes) else (urllib.parse.urlencode(fields).encode() if fields is not None else None)
    req = urllib.request.Request(base + path, data=data, headers=headers)
    try:
        response = urllib.request.build_opener(
            NoRedirect, urllib.request.HTTPSHandler(context=HTTP_TLS_CONTEXT)
        ).open(req, timeout=15)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        return response.status, response.headers, response.read()


def ready_runtime(container):
    # HTTP may accept traffic before the independently started workers publish
    # their first ready heartbeat. Require the complete existing health check.
    deadline=time.monotonic()+15
    for attempt in range(40):
        if time.monotonic()>=deadline:break
        try:
            result=subprocess.run(['docker','exec',container,'node','scripts/healthcheck.mjs'],text=True,capture_output=True,timeout=6)
            if result.returncode == 0:
                print(result.stdout.strip(),flush=True)
                return
        except subprocess.TimeoutExpired:
            pass
        if attempt < 39:time.sleep(.25)
    raise RuntimeError('Runtime workers did not become healthy within the bounded startup check')


def smoke(base):
    for path in ('/', '/giris', '/robots.txt', '/sitemap.xml'):
        status, _, body = request(base, path)
        if status != 200 or not body:
            raise RuntimeError('HTTP smoke failed: ' + path + ' ' + str(status))
    # Check an actual generated JS/CSS asset, not just server-rendered HTML.
    body = request(base, '/giris')[2].decode()
    asset = re.search(r'(?:src|href)="(/_astro/[^"?]+\.(?:js|css))', body)
    if not asset or request(base, asset[1])[0] != 200:
        raise RuntimeError('Built client asset check failed')
    print('PASS HTTP routes and built asset: ' + base, flush=True)


def ready(base):
    for attempt in range(40):
        try:
            if request(base, '/giris')[0] == 200:
                return
        except OSError:
            pass
        time.sleep(.5)
    raise RuntimeError('Application did not become ready: ' + base)


def content_fingerprint(path, projection=None, *, omit_new_game_flag=False):
    """Hash rows without retaining their private contents in release reports."""
    with closing(sqlite3.connect('file:' + str(path) + '?mode=ro', uri=True)) as db, db:
        if projection is None:
            tables = [row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name!='schema_migrations'")]
            projection = {table: [row[1] for row in db.execute('PRAGMA table_info(' + quote_identifier(table) + ')')]
                          for table in tables}
        result = {}
        for table, columns in projection.items():
            sql = 'SELECT ' + ','.join(map(quote_identifier, columns)) + ' FROM ' + quote_identifier(table)
            if omit_new_game_flag and table == 'settings':
                sql += " WHERE key != 'game_cards_visible'"
            rows = []
            for row in db.execute(sql):
                encoded = json.dumps(list(row), default=lambda value: {'blob': value.hex()}, separators=(',', ':')).encode()
                rows.append(hashlib.sha256(encoded).hexdigest())
            result[table] = hashlib.sha256(''.join(sorted(rows)).encode()).hexdigest()
        return projection, result


def quote_identifier(value):
    return '"' + value.replace('"', '""') + '"'


def verify_upgrade(image, data):
    before_columns, before = content_fingerprint(data / 'arena.sqlite')
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
        prior_version = db.execute('PRAGMA user_version').fetchone()[0]
        flag_absent = ('settings' in before_columns and
                       not db.execute("SELECT 1 FROM settings WHERE key='game_cards_visible'").fetchone())
    # Run the migration entrypoint alone, before either web or worker can write.
    output = command('docker', 'run', '--rm', '--memory', '384m', '-v', str(data) + ':/data',
                     image, 'node', 'scripts/migrate.mjs')
    summary = json.loads(output.splitlines()[-1])
    # Migration 21 inserts one default-off setting. Existing settings, including
    # a pre-existing game flag, and every other table must remain byte-identical.
    added_flag = flag_absent and prior_version < 21 <= summary.get('version', 0)
    if added_flag:
        with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
            if db.execute("SELECT value FROM settings WHERE key='game_cards_visible'").fetchall() != [('0',)]:
                raise RuntimeError('Game-card migration must add exactly the default-off flag')
    if content_fingerprint(data / 'arena.sqlite', before_columns, omit_new_game_flag=added_flag)[1] != before:
        raise RuntimeError('Upgrade modified existing records; production not replaced')
    command('docker', 'run', '--rm', '-v', str(data) + ':/data', image,
            'node', 'scripts/migrate.mjs', '--check')
    print('PASS migration upgrade and preservation of every existing table row', flush=True)
    return summary


def verify_editor_conflicts(base, data, cookie, csrf):
    fixtures = []
    unique = 'release-' + secrets.token_hex(6)
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db, db:
        author = db.execute("INSERT INTO members(login,display_name,registered_at) VALUES(?,?,?)", (unique, 'Release editor', int(time.time()))).lastrowid
        category = db.execute('INSERT INTO categories(name,slug) VALUES(?,?)', (unique, unique)).lastrowid
    for kind, table, editor, state_action in [('post', 'posts', 'duzenle', 'archive-post'), ('page', 'pages', 'sayfalar', 'trash-page')]:
        fields = {'action': 'save-' + kind, 'csrf': csrf, 'title': unique + kind, 'slug': unique + '-' + kind,
                  'content': '<p>Original release fixture</p>', 'status': 'draft', 'footer_visible': '1',
                  'category_id': category, 'author_id': author}
        status, headers, _ = request(base, '/api/manage', fields, 'https://arenaturka.com', cookie)
        location = headers.get('Location', '')
        match = re.fullmatch('/admin/' + editor + r'/(\d+)\?kaydedildi=1', location)
        if status != 303 or not match:
            raise RuntimeError('Content conflict gate could not create ' + kind)
        identity = int(match[1])
        status, _, body = request(base, '/admin/' + editor + '/' + str(identity), cookie=cookie)
        version_match = re.search(r'name="version" value="(\d+)"', body.decode())
        if status != 200 or not version_match:
            raise RuntimeError('Editor did not render its version token: ' + kind)
        version = int(version_match[1])
        update = {**fields, 'id': identity, 'version': version, 'title': unique + ' changed'}
        if request(base, '/api/manage', update, 'https://arenaturka.com', cookie)[0] != 303:
            raise RuntimeError('Fresh editor save failed: ' + kind)
        if request(base, '/api/manage', {**update, 'title': 'Stale overwrite'}, 'https://arenaturka.com', cookie)[0] != 409:
            raise RuntimeError('Stale editor overwrote fresh content: ' + kind)
        with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
            current = db.execute('SELECT version FROM content_versions WHERE kind=? AND entity_id=?', (kind, identity)).fetchone()[0]
            if db.execute('SELECT title FROM ' + table + ' WHERE id=?', (identity,)).fetchone()[0] != update['title']:
                raise RuntimeError('Stale save changed content: ' + kind)
            target = db.execute('SELECT min(version) FROM content_revisions WHERE kind=? AND entity_id=?', (kind, identity)).fetchone()[0]
        if request(base, '/api/manage', {'action': state_action, 'csrf': csrf, 'id': identity, 'version': current}, 'https://arenaturka.com', cookie)[0] != 303:
            raise RuntimeError('State change failed: ' + kind)
        if request(base, '/api/manage', {**fields, 'id': identity, 'version': current, 'status': 'published'}, 'https://arenaturka.com', cookie)[0] != 409:
            raise RuntimeError('Stale editor republished removed content: ' + kind)
        with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
            current = db.execute('SELECT version FROM content_versions WHERE kind=? AND entity_id=?', (kind, identity)).fetchone()[0]
        restore = {'action': 'restore-content-revision', 'kind': kind, 'id': identity, 'version': current,
                   'target_version': target, 'confirm': 'yes', 'csrf': csrf}
        if request(base, '/api/manage', restore, 'https://arenaturka.com', cookie)[0] != 303:
            raise RuntimeError('Revision restore failed: ' + kind)
        if request(base, '/api/manage', restore, 'https://arenaturka.com', cookie)[0] != 409:
            raise RuntimeError('Stale revision restore was accepted: ' + kind)
        with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
            row = db.execute('SELECT title,content,status FROM ' + table + ' WHERE id=?', (identity,)).fetchone()
            if row != (fields['title'], fields['content'], 'draft'):
                raise RuntimeError('Revision restore did not preserve content as a draft: ' + kind)
        fixtures.append({'kind': kind, 'id': identity, 'fields': fields})
    print('PASS HTTP editor conflicts, removed-content protection and draft revision restore', flush=True)
    return fixtures


def verify_comment_moderation(base, data, cookie, csrf):
    # Only the isolated candidate database; no production comments are mutated.
    unique = 'release-comment-' + secrets.token_hex(6)
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db, db:
        member = db.execute("INSERT INTO members(login,display_name,registered_at) VALUES(?,?,?)", (unique, unique, int(time.time()))).lastrowid
        category = db.execute('INSERT INTO categories(name,slug) VALUES(?,?)', (unique, unique)).lastrowid
        post = db.execute("INSERT INTO posts(title,slug,content,category_id,author_id,status,created_at,updated_at) VALUES(?,?,?,?,?,'published',1,1)", (unique, unique, '<p>Fixture</p>', category, member)).lastrowid
        identity = -db.execute("INSERT INTO guest_comments(post_id,author_name,content,created_at,request_hash) VALUES(?,?,?,1,?)", (post, unique, '<p>Preserved comment</p>', unique)).lastrowid
    def state():
        with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
            return db.execute('SELECT state,version FROM comment_moderation WHERE comment_id=?', (identity,)).fetchone()
    fields = {'action':'moderate-comment','id':identity,'version':state()[1],'status':'approved','csrf':csrf}
    for path in ['/admin/yorumlar?q=' + unique, '/admin/yorumlar/' + str(identity)]:
        status, _, body = request(base, path, cookie=cookie)
        if status != 200 or unique.encode() not in body:
            raise RuntimeError('Comment moderation page did not render its fixture')
    if request(base, '/api/manage', fields, 'https://evil.test', cookie)[0] != 403:
        raise RuntimeError('Comment moderation accepted foreign Origin')
    if request(base, '/api/manage', {**fields,'csrf':'wrong'}, 'https://arenaturka.com', cookie)[0] != 403:
        raise RuntimeError('Comment moderation accepted invalid CSRF')
    if request(base, '/api/manage', fields, 'https://arenaturka.com', cookie)[0] != 303:
        raise RuntimeError('Comment approval failed')
    if request(base, '/api/manage', fields, 'https://arenaturka.com', cookie)[0] != 409:
        raise RuntimeError('Comment stale version was accepted')
    for action, target in [('delete-comment','trash'),('moderate-comment','pending')]:
        payload = {**fields,'action':action,'status':target,'version':state()[1],'confirm':'yes'}
        if request(base, '/api/manage', payload, 'https://arenaturka.com', cookie)[0] != 303 or state()[0] != target:
            raise RuntimeError('Comment trash or restore failed')
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
        content, status = db.execute('SELECT content,status FROM guest_comments WHERE id=?', (-identity,)).fetchone()
        audit = db.execute('SELECT actor,operation FROM comment_audit WHERE comment_id=? ORDER BY id', (identity,)).fetchall()
    if content != '<p>Preserved comment</p>' or status != 'pending' or [row[1] for row in audit] != ['approved','trash','pending'] or not all(row[0] for row in audit):
        raise RuntimeError('Comment content, private audit or visibility was lost')
    print('PASS real HTTP comment moderation, stale conflicts, trash restoration and actor audit', flush=True)


def newsroom_draft_request(base, cookie, fields, origin='https://arenaturka.com'):
    body = json.dumps(fields).encode()
    status, _, raw = request(base, '/api/newsroom/drafts', body, origin, cookie, {'Content-Type': 'application/json'})
    try:
        return status, json.loads(raw)
    except ValueError:
        return status, {}


def verify_newsroom_drafts(base, data, cookie, csrf):
    unique = 'release-newsroom-' + secrets.token_hex(6)
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db, db:
        author = db.execute("INSERT INTO members(login,display_name,registered_at) VALUES(?,?,?)", (unique, 'Release newsroom', int(time.time()))).lastrowid
        category = db.execute('INSERT INTO categories(name,slug) VALUES(?,?)', (unique, unique)).lastrowid
        game = db.execute("INSERT INTO games(igdb_id,name,url) VALUES(?,?,'https://www.igdb.com/games/release')", (secrets.randbelow(10**9) + 10**9, unique)).lastrowid
    status, _, body = request(base, '/api/newsroom/drafts', cookie=cookie)
    if status != 200 or json.loads(body).get('csrf') != csrf:
        raise RuntimeError('Newsroom draft endpoint did not return the session CSRF token')
    fields = {'csrf': csrf, 'event_key': unique, 'title': unique, 'slug': unique, 'content': '<p>Release newsroom draft</p>',
              'category_id': category, 'author_id': author,
              'cover': '/media/' + 'a' * 24 + '.jpg', 'new_tags': [unique], 'game_id': game}
    status, missing = newsroom_draft_request(base, cookie, {k: v for k, v in fields.items() if k != 'game_id'})
    if status != 400 or missing.get('code') != 'required_field':
        raise RuntimeError('Newsroom endpoint accepted a draft without a related game')
    status, created = newsroom_draft_request(base, cookie, fields)
    if status != 201 or created.get('status') != 'draft' or not created.get('id'):
        raise RuntimeError('Newsroom draft endpoint could not create a draft')
    identity, version = created['id'], created['version']
    status, retry = newsroom_draft_request(base, cookie, fields)
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
        copies = db.execute('SELECT count(*) FROM posts WHERE title=?', (unique,)).fetchone()[0]
    if status != 200 or not retry.get('replayed') or retry.get('id') != identity or copies != 1:
        raise RuntimeError('Newsroom retry by event key created or lost a draft')
    update = {**fields, 'id': identity, 'version': version, 'content': '<p>Release newsroom update</p>'}
    status, updated = newsroom_draft_request(base, cookie, update)
    if status != 200 or updated.get('version', 0) <= version:
        raise RuntimeError('Newsroom draft update with captured version failed')
    status, stale = newsroom_draft_request(base, cookie, {**update, 'content': '<p>Stale newsroom overwrite</p>'})
    if status != 409 or stale.get('code') != 'conflict':
        raise RuntimeError('Stale newsroom draft save was not rejected')
    status, _ = newsroom_draft_request(base, cookie, {**fields, 'event_key': unique + '-publish', 'title': unique + ' publish', 'slug': unique + '-publish', 'status': 'scheduled'})
    if status != 403:
        raise RuntimeError('Newsroom endpoint accepted a scheduling request')
    if request(base, '/api/manage', {'action': 'archive-post', 'csrf': csrf, 'id': identity, 'version': updated['version']}, 'https://arenaturka.com', cookie)[0] != 303:
        raise RuntimeError('Newsroom gate could not archive its fixture')
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
        current = db.execute("SELECT version FROM content_versions WHERE kind='post' AND entity_id=?", (identity,)).fetchone()[0]
    status, refused = newsroom_draft_request(base, cookie, {**update, 'version': current, 'title': 'Non-draft overwrite'})
    if status != 409 or refused.get('code') != 'not_draft':
        raise RuntimeError('Newsroom endpoint changed a record that is not a draft')
    if newsroom_draft_request(base, cookie, {**fields, 'event_key': unique + '-origin'}, 'https://foreign.invalid')[0] != 403:
        raise RuntimeError('Newsroom endpoint accepted a foreign origin')
    if newsroom_draft_request(base, cookie, {**fields, 'event_key': unique + '-csrf', 'csrf': 'invalid'})[0] != 403:
        raise RuntimeError('Newsroom endpoint accepted an invalid CSRF token')
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
        row = db.execute('SELECT title,content,status FROM posts WHERE id=?', (identity,)).fetchone()
        extra = db.execute('SELECT count(*) FROM posts WHERE author_id=? AND id<>?', (author, identity)).fetchone()[0]
    if row != (unique, '<p>Release newsroom update</p>', 'archived') or extra:
        raise RuntimeError('Newsroom gate rejection changed stored content')
    print('PASS HTTP newsroom draft-only creation, idempotent retry, conflicts and publication refusal', flush=True)


def newsroom_media_request(base, cookie, fields, origin='https://arenaturka.com'):
    body = json.dumps(fields).encode()
    status, _, raw = request(base, '/api/newsroom/media', body, origin, cookie, {'Content-Type': 'application/json'})
    try:
        return status, json.loads(raw)
    except ValueError:
        return status, {}


def verify_newsroom_media(base, data, cookie, csrf):
    """The image import must refuse private and non-HTTPS targets without any network access."""
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
        before = db.execute('SELECT count(*) FROM media').fetchone()[0]
    alt = 'Release image import gate'
    for target, code in (('https://127.0.0.1/x.png', 'blocked_address'), ('https://169.254.169.254/latest/meta-data', 'blocked_address'),
                         ('https://[::1]/x.png', 'blocked_address'), ('http://example.com/x.png', 'invalid_url')):
        status, body = newsroom_media_request(base, cookie, {'csrf': csrf, 'source_url': target, 'alt': alt})
        if status != 400 or body.get('code') != code:
            raise RuntimeError('Newsroom image import accepted a private or non-HTTPS address: ' + target)
    if newsroom_media_request(base, cookie, {'csrf': 'invalid', 'source_url': 'https://example.com/x.png', 'alt': alt})[0] != 403:
        raise RuntimeError('Newsroom image import accepted an invalid CSRF token')
    if newsroom_media_request(base, cookie, {'csrf': csrf, 'source_url': 'https://example.com/x.png', 'alt': alt}, 'https://foreign.invalid')[0] != 403:
        raise RuntimeError('Newsroom image import accepted a foreign origin')
    if newsroom_media_request(base, cookie, {'csrf': csrf, 'source_url': 'https://example.com/x.png', 'alt': alt, 'status': 'published'})[0] != 400:
        raise RuntimeError('Newsroom image import accepted unknown fields')
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
        after = db.execute('SELECT count(*) FROM media').fetchone()[0]
    if after != before:
        raise RuntimeError('Newsroom image import refusals changed the media library')
    print('PASS HTTP newsroom image import refuses private targets, foreign origins and invalid CSRF', flush=True)


def token_request(base, token, path, fields=None, origin='https://arenaturka.com'):
    body = json.dumps(fields).encode() if fields is not None else None
    headers = {'Content-Type': 'application/json'}
    if token:
        headers['Authorization'] = 'Bearer ' + token
    status, _, raw = request(base, path, body, origin if body is not None else None, '', headers)
    try:
        return status, json.loads(raw)
    except ValueError:
        return status, {}


def verify_newsroom_token(base, data, cookie, csrf):
    """The automation token must work only on its listed routes and die on revocation."""
    body = json.dumps({'csrf': csrf, 'action': 'create'}).encode()
    status, _, raw = request(base, '/api/newsroom/token', body, 'https://arenaturka.com', cookie, {'Content-Type': 'application/json'})
    created = json.loads(raw) if status == 201 else {}
    token = created.get('token', '')
    if not re.fullmatch('arn_[0-9a-f]{64}', token):
        raise RuntimeError('Newsroom token could not be created by an administrator session')
    try:
        status, probe = token_request(base, token, '/api/newsroom/drafts?event_key=release-token-probe')
        if status != 200 or not probe.get('csrf'):
            raise RuntimeError('Newsroom token did not authenticate the draft endpoint')
        token_csrf = probe['csrf']
        status, _ = token_request(base, token, '/api/tags?q=a')
        if status != 200:
            raise RuntimeError('Newsroom token did not allow the read-only tag lookup')
        for path, fields in (('/api/newsroom/token', None), ('/api/manage', {'csrf': token_csrf, 'action': 'logout'}),
                             ('/api/newsroom/token', {'csrf': token_csrf, 'action': 'create'}), ('/api/media', None), ('/admin', None)):
            if token_request(base, token, path, fields)[0] not in (401, 303, 302, 405):
                raise RuntimeError('Newsroom token reached a route outside its allow list: ' + path)
        if token_request(base, token, '/api/tags', {'csrf': token_csrf})[0] == 200:
            raise RuntimeError('Newsroom token was accepted for a write on a read-only route')
        if token_request(base, token, '/api/newsroom/game-profile?game_id=0')[0] != 400:
            raise RuntimeError('Newsroom token could not reach the game profile endpoint')
        if token_request(base, token, '/api/newsroom/drafts', {'csrf': token_csrf, 'event_key': 'x', 'title': 't', 'content': '<p>x</p>', 'category_id': 1, 'author_id': 1, 'status': 'scheduled'})[0] != 403:
            raise RuntimeError('Newsroom token accepted a scheduling request')
        if token_request(base, token, '/api/newsroom/drafts', {'csrf': token_csrf}, 'https://foreign.invalid')[0] != 403:
            raise RuntimeError('Newsroom token accepted a foreign origin')
        if token_request(base, token, '/api/newsroom/media', {'csrf': 'invalid', 'source_url': 'https://example.com/x.png', 'alt': 'a'})[0] != 403:
            raise RuntimeError('Newsroom token accepted an invalid CSRF value')
        if token_request(base, token[:-1] + ('0' if token[-1] != '0' else '1'), '/api/newsroom/drafts?event_key=x')[0] != 401:
            raise RuntimeError('A wrong newsroom token was accepted')
    finally:
        body = json.dumps({'csrf': csrf, 'action': 'revoke'}).encode()
        request(base, '/api/newsroom/token', body, 'https://arenaturka.com', cookie, {'Content-Type': 'application/json'})
    if token_request(base, token, '/api/newsroom/drafts?event_key=release-token-probe')[0] != 401:
        raise RuntimeError('A revoked newsroom token still authenticated')
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
        if db.execute("SELECT count(*) FROM settings WHERE key='newsroom_token'").fetchone()[0]:
            raise RuntimeError('Newsroom token gate left a credential behind')
    print('PASS HTTP newsroom automation token: allow-listed routes only, no publication, revocation and cleanup', flush=True)


def html_generation(data):
    with closing(sqlite3.connect('file:' + str(data / 'arena.sqlite') + '?mode=ro', uri=True)) as db:
        row = db.execute('SELECT epoch,generation FROM html_invalidation WHERE id=1').fetchone()
    if not row or not re.fullmatch('[a-f0-9]{32}', row[0]) or not isinstance(row[1], int) or row[1] < 0:
        raise RuntimeError('Invalid HTML invalidation state')
    return row


def require_html_invalidation(data, before):
    after = html_generation(data)
    if after[0] != before[0] or after[1] <= before[1]:
        raise RuntimeError('Content write did not advance durable HTML invalidation')


def verify_previous_content_writes(base, data, cookie, csrf, fixtures):
    for fixture in fixtures:
        kind, identity = fixture['kind'], fixture['id']
        html_before = html_generation(data)
        with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
            before = db.execute('SELECT version FROM content_versions WHERE kind=? AND entity_id=?', (kind, identity)).fetchone()[0]
        fields = {**fixture['fields'], 'id': identity, 'csrf': csrf, 'version': before, 'title': 'Previous image compatibility write'}
        if request(base, '/api/manage', fields, 'https://arenaturka.com', cookie)[0] != 303:
            raise RuntimeError('Previous image content write failed: ' + kind)
        with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
            after = db.execute('SELECT version FROM content_versions WHERE kind=? AND entity_id=?', (kind, identity)).fetchone()[0]
            snapshot = json.loads(db.execute('SELECT snapshot FROM content_revisions WHERE kind=? AND entity_id=? ORDER BY version DESC LIMIT 1', (kind, identity)).fetchone()[0])
            if after <= before or snapshot['title'] != fields['title']:
                raise RuntimeError('Previous image bypassed content history triggers: ' + kind)
        require_html_invalidation(data, html_before)
    print('PASS previous image writes advance content versions, HTML generation and retain history', flush=True)


def verify_cache_invalidation(base, data, cookie, csrf):
    if not base.startswith('http://127.0.0.1:'):
        raise RuntimeError('Cache invalidation fixture requires an isolated loopback candidate')
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
        before = db.execute('SELECT coalesce(max(id),0) FROM background_jobs').fetchone()[0]
    status, _, _ = request(base, '/api/maintenance', {'operation': 'clear-cache', 'csrf': csrf}, 'https://arenaturka.com', cookie)
    if status not in (202, 303):
        raise RuntimeError('Cache invalidation could not enqueue maintenance')
    for attempt in range(80):
        with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
            job = db.execute("SELECT id,status FROM background_jobs WHERE id>? AND operation='clear-cache' ORDER BY id DESC LIMIT 1", (before,)).fetchone()
        if job and job[1] == 'succeeded':
            break
        if job and job[1] == 'failed':
            raise RuntimeError('Cache invalidation worker failed')
        time.sleep(.25)
    else:
        raise RuntimeError('Cache invalidation worker timed out')
    for path in ['/', '/robots.txt', '/admin', '/', '/admin']:
        if request(base, path, cookie=cookie)[0] != 200:
            raise RuntimeError('Cache invalidation broke public/admin requests: ' + path)
    print('PASS real worker cache invalidation followed by successful public/admin HTTP requests', flush=True)


def verify_albums(base, data, cookie, csrf, fixtures):
    if not base.startswith('http://127.0.0.1:'):
        raise RuntimeError('Album fixtures require an isolated loopback candidate')
    unique = 'release-album-' + secrets.token_hex(6)
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db, db:
        media = [db.execute('INSERT INTO media(filename,sha256,mime,size,created_at,alt,caption) VALUES(?,?,?,?,?,?,?)',
                            (unique + str(i) + '.png', unique + str(i), 'image/png', 1, int(time.time()), 'Photo ' + str(i), 'Caption ' + str(i))).lastrowid for i in range(9)]
    fields = {'action': 'save-album', 'csrf': csrf, 'name': unique, 'media_ids': json.dumps(media[:8])}
    for origin, token in [('https://foreign.invalid', csrf), ('https://arenaturka.com', 'invalid')]:
        if request(base, '/api/manage', {**fields, 'csrf': token}, origin, cookie)[0] != 403:
            raise RuntimeError('Album write bypassed Origin/CSRF')
    status, headers, _ = request(base, '/api/manage', fields, 'https://arenaturka.com', cookie)
    found = re.fullmatch(r'/admin/medya/albumler/([a-f0-9]{32})\?kaydedildi=1', headers.get('Location', ''))
    if status != 303 or not found:
        raise RuntimeError('Album HTTP creation failed')
    identity = found[1]
    status, _, body = request(base, '/api/albums/' + identity, cookie=cookie)
    detail = json.loads(body) if status == 200 else {}
    fallback = detail.get('html', '')
    if '+2 fotoğraf' not in fallback or fallback.count('<img ') != 6:
        raise RuntimeError('Album did not render six-image fallback')
    if request(base, '/admin/medya/albumler/' + identity, cookie=cookie)[0] != 200:
        raise RuntimeError('Album editor unavailable')
    original = fixtures[0]['fields']
    post_fields = {**original, 'csrf': csrf, 'title': unique, 'slug': unique, 'content': '<p>Before</p>' + fallback + '<p>After</p>', 'status': 'published'}
    status, headers, _ = request(base, '/api/manage', post_fields, 'https://arenaturka.com', cookie)
    found = re.fullmatch(r'/admin/duzenle/(\d+)\?kaydedildi=1', headers.get('Location', ''))
    if status != 303 or not found:
        raise RuntimeError('Album could not be embedded in content')
    post_id = int(found[1])
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
        before = db.execute('SELECT content,updated_at FROM posts WHERE id=?', (post_id,)).fetchone()
        version = db.execute("SELECT version FROM content_versions WHERE kind='post' AND entity_id=?", (post_id,)).fetchone()[0]
    update = {**fields, 'id': identity, 'version': detail['album']['version'], 'media_ids': json.dumps(list(reversed(media)))}
    if request(base, '/api/manage', update, 'https://arenaturka.com', cookie)[0] != 303:
        raise RuntimeError('Album ordered update failed')
    if request(base, '/api/manage', update, 'https://arenaturka.com', cookie)[0] != 409:
        raise RuntimeError('Album stale editor was accepted')
    for action, entity, submitted in [('delete-album', identity, 2), ('delete-media', media[0], '')]:
        if request(base, '/api/manage', {'action': action, 'id': entity, 'version': submitted, 'confirm': 'yes', 'csrf': csrf}, 'https://arenaturka.com', cookie)[0] != 409:
            raise RuntimeError('Album/media deletion protection failed')
    if request(base, '/api/manage', {**update, 'version': 2, 'media_ids': '[]'}, 'https://arenaturka.com', cookie)[0] != 409:
        raise RuntimeError('Used album was emptied')
    status, _, body = request(base, '/' + unique)
    if status != 200 or '+3 fotoğraf' not in body.decode() or 'arena-album-data' not in body.decode():
        raise RuntimeError('Public album did not resolve current ordered members')
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
        if db.execute('SELECT content,updated_at FROM posts WHERE id=?', (post_id,)).fetchone() != before or db.execute("SELECT version FROM content_versions WHERE kind='post' AND entity_id=?", (post_id,)).fetchone()[0] != version:
            raise RuntimeError('Album update rewrote its article')
    fixtures.append({'kind': 'post', 'id': post_id, 'fields': post_fields, 'album_id': identity})
    print('PASS HTTP album CRUD, stale writes, deletion protection and dynamic public rendering without article rewrites', flush=True)


def verify_previous_album_writes(base, data, cookie, fixtures):
    for fixture in fixtures:
        identity = fixture.get('album_id')
        if not identity:
            continue
        with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
            content = db.execute('SELECT content FROM posts WHERE id=?', (fixture['id'],)).fetchone()[0]
            usage = db.execute("SELECT count(*) FROM media_album_usage WHERE album_id=? AND kind='post' AND entity_id=?", (identity, fixture['id'])).fetchone()[0]
            if 'arena-album-ref-' + identity not in content or not usage:
                raise RuntimeError('Previous image stripped the album reference or bypassed usage triggers')
        status, _, body = request(base, '/' + fixture['fields']['slug'])
        if status != 200 or 'arena-album-ref-' + identity not in body.decode() or 'arena-gallery' not in body.decode():
            raise RuntimeError('Previous image cannot display the static album fallback')
    print('PASS previous-image album identity, static fallback and trigger-backed usage after real HTTP writes', flush=True)


def media_editor_version(base, identity, cookie):
    status, _, body = request(base, '/admin/medya/' + str(identity), cookie=cookie)
    found = re.search(r'name="version" value="([a-f0-9]{64})"', body.decode())
    if status != 200 or not found:
        raise RuntimeError('Media editor did not render its version token')
    return found[1]


def wait_media_job(data, identity):
    # The propagation job scans the whole content library and grows with it (about 45 s on the 2026-11-17
    # production copy, for the deployed image too). Allow 120 s: a hung or failed worker is still detected.
    for attempt in range(480):
        with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
            row = db.execute("SELECT status,result FROM background_jobs WHERE kind='media' AND resource_id=? ORDER BY id DESC LIMIT 1", (identity,)).fetchone()
        if row and row[0] == 'failed':
            raise RuntimeError('Media conflict gate worker failed')
        if row and row[0] == 'succeeded':
            return json.loads(row[1])
        time.sleep(.25)
    raise RuntimeError('Media conflict gate worker timed out')


def verify_media_conflicts(base, data, cookie, csrf):
    unique = 'release-media-' + secrets.token_hex(6)
    original = '<figure><img src="/media/' + unique + '.png" alt="Old"><figcaption>Original caption</figcaption></figure>'
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db, db:
        author = db.execute('SELECT id FROM members LIMIT 1').fetchone()[0]
        category = db.execute('SELECT id FROM categories LIMIT 1').fetchone()[0]
        identity = db.execute("INSERT INTO media(filename,original_url,sha256,mime,size,created_at,alt) VALUES(?,?,?,'image/png',1,1,'Old')", (unique+'.png','https://example.test/'+unique,unique)).lastrowid
        alias = db.execute("INSERT INTO media(filename,original_url,sha256,mime,size,created_at,alt) VALUES(?,?,?,'image/png',1,1,'Alias old')", (unique+'-alias.png','https://example.test/'+unique,unique+'-alias')).lastrowid
        posts = [db.execute("INSERT INTO posts(title,slug,content,status,category_id,author_id,created_at,updated_at,search_text) VALUES(?,?,?,'draft',?,?,1,1,'')", (unique+str(i),unique+str(i),original,category,author)).lastrowid for i in range(2)]
        baseline = db.execute('SELECT version FROM media_versions WHERE media_id=?',(identity,)).fetchone()[0]
    version = media_editor_version(base, identity, cookie)
    alias_version = media_editor_version(base, alias, cookie)
    fields = {'action':'save-media','id':identity,'csrf':csrf,'version':version,'title':'Release media','alt':'New alt','caption':'New caption','description':'Release fixture'}
    if request(base, '/api/manage', fields, 'https://arenaturka.com', cookie)[0] != 303:
        raise RuntimeError('Fresh media save failed')
    for stale in [fields,{**fields,'version':''},{**fields,'id':alias,'version':alias_version}]:
        if request(base, '/api/manage', stale, 'https://arenaturka.com', cookie)[0] != 409:
            raise RuntimeError('Stale or missing media version accepted')
    wait_media_job(data, identity)
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db, db:
        job = db.execute('SELECT job_id FROM media_metadata_versions WHERE media_id=?',(identity,)).fetchone()[0]
        db.execute("UPDATE posts SET content='<p>Later edit</p>' WHERE id=?",(posts[1],))
    undo = {'action':'rollback-media-propagation','id':identity,'job_id':job,'version':media_editor_version(base,identity,cookie),'csrf':csrf,'confirm':'yes'}
    if request(base,'/api/manage',{**undo,'csrf':'wrong'},'https://arenaturka.com',cookie)[0] != 403:
        raise RuntimeError('Media undo accepted invalid CSRF')
    if request(base,'/api/manage',{**undo,'confirm':''},'https://arenaturka.com',cookie)[0] != 400:
        raise RuntimeError('Media undo accepted missing confirmation')
    if request(base,'/api/manage',undo,'https://arenaturka.com',cookie)[0] != 303:
        raise RuntimeError('Media propagation undo failed')
    result = wait_media_job(data,identity)
    if result.get('restoredPosts') != 1 or result.get('skippedPosts') != 1:
        raise RuntimeError('Media undo did not preserve a later editorial change')
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
        if db.execute('SELECT content FROM posts WHERE id=?',(posts[0],)).fetchone()[0] != original or db.execute('SELECT content FROM posts WHERE id=?',(posts[1],)).fetchone()[0] != '<p>Later edit</p>':
            raise RuntimeError('Media undo did not restore exact markup')
    restore = {'action':'restore-media-revision','id':identity,'target_version':baseline,'version':media_editor_version(base,identity,cookie),'csrf':csrf,'confirm':'yes'}
    if request(base,'/api/manage',restore,'https://arenaturka.com',cookie)[0] != 303:
        raise RuntimeError('Media history restore failed')
    if request(base,'/api/manage',restore,'https://arenaturka.com',cookie)[0] != 409:
        raise RuntimeError('Stale media history restore accepted')
    wait_media_job(data,identity)
    print('PASS HTTP media/alias conflicts, revision restore and safe propagation undo', flush=True)


def verify_previous_media_writes(base, data, cookie, csrf):
    unique = 'previous-media-' + secrets.token_hex(6)
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db, db:
        identity = db.execute("INSERT INTO media(filename,sha256,mime,size,created_at) VALUES(?,?,'image/png',1,1)",(unique+'.png',unique)).lastrowid
        before = db.execute('SELECT version FROM media_versions WHERE media_id=?',(identity,)).fetchone()[0]
    status, _, body = request(base,'/admin/medya/'+str(identity),cookie=cookie)
    if status != 200:
        raise RuntimeError('Previous image media editor failed')
    token = re.search(r'name="version" value="([a-f0-9]{64})"',body.decode())
    fields = {'action':'save-media','id':identity,'csrf':csrf,'title':'Previous image','alt':'Previous alt','caption':'','description':'','version':token[1] if token else ''}
    if request(base,'/api/manage',fields,'https://arenaturka.com',cookie)[0] != 303:
        raise RuntimeError('Previous image media write failed')
    wait_media_job(data,identity)
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
        after = db.execute('SELECT version FROM media_versions WHERE media_id=?',(identity,)).fetchone()[0]
        snapshot = json.loads(db.execute('SELECT snapshot FROM media_revisions WHERE media_id=? ORDER BY version DESC LIMIT 1',(identity,)).fetchone()[0])
        if after <= before or snapshot['alt'] != 'Previous alt':
            raise RuntimeError('Previous image media writes bypassed history')
    print('PASS previous image media writes retain versions and history', flush=True)


def verify_mail_status(base, cookie, csrf):
    status, _, body = request(base, '/admin/bakim', cookie=cookie)
    if status != 200 or 'Üyelik e-postaları'.encode() not in body:
        raise RuntimeError('Mail queue status UI failed')
    for token in [csrf, 'wrong']:
        fields = {'action':'retry-member-mail','id':0,'csrf':token}
        status, _, _ = request(base, '/api/manage', fields, 'https://arenaturka.com', cookie)
        if status != (400 if token == csrf else 403):
            raise RuntimeError('Mail retry validation or CSRF gate failed')
    for value in [csrf, 'wrong']:
        status, _, _ = request(base, '/api/manage', {'action':'retry-contact-mail','id':0,'csrf':value}, 'https://arenaturka.com', cookie)
        if status != (400 if value == csrf else 403):
            raise RuntimeError('Contact mail retry validation or CSRF gate failed')
    print('PASS mail status UI and authenticated retry CSRF validation', flush=True)


def member_editor_version(base, identity, cookie):
    status, _, body = request(base, '/admin/uyeler?duzenle=' + str(identity), cookie=cookie)
    found = re.search(r'data-member-id="' + str(identity) + r'" data-member-version="([1-9][0-9]*)"', body.decode())
    if status != 200 or not found:
        raise RuntimeError('Member editor did not render its captured identity version')
    return int(found[1])


def member_fixture(data, suffix):
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db, db:
        identity = db.execute("INSERT INTO members(login,display_name,email,registered_at,source_active) VALUES(?,?,?,?,1)",
                              ('release_identity_' + suffix, 'Identity fixture', 'identity-' + suffix + '@example.test', int(time.time()))).lastrowid
    return identity


def verify_member_conflicts(base, data, cookie, csrf):
    identity = member_fixture(data, secrets.token_hex(4))
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
        login, email = db.execute('SELECT login,email FROM members WHERE id=?', (identity,)).fetchone()
    version = member_editor_version(base, identity, cookie)
    fields = {'action':'update-member','id':identity,'csrf':csrf,'version':version,
              'login':login,'display_name':'First editor winner','email':email,'group_id':0}
    if request(base, '/api/manage', fields, 'https://arenaturka.com', cookie)[0] != 303:
        raise RuntimeError('Member conflict gate could not save the fresh editor')
    for patch in ({}, {'version':''}):
        status, _, body = request(base, '/api/manage', {**fields, **patch, 'display_name':'Stale editor input'}, 'https://arenaturka.com', cookie)
        if status != 409 or not json.loads(body).get('conflict'):
            raise RuntimeError('Stale/missing member version was not rejected')
    for mutation in ({'action':'assign-member-group','member_id':identity,'group_id':0},
                     {'action':'delete-member','id':identity,'confirm':'yes'}):
        if request(base, '/api/manage', {**mutation,'version':version,'csrf':csrf}, 'https://arenaturka.com', cookie)[0] != 409:
            raise RuntimeError('Stale member list mutation was not rejected')
    fresh = member_editor_version(base, identity, cookie)
    if request(base, '/api/manage', {**fields,'version':fresh,'csrf':'invalid'}, 'https://arenaturka.com', cookie)[0] != 403:
        raise RuntimeError('Member identity CSRF gate failed')
    if request(base, '/api/manage', {**fields,'version':fresh}, 'https://foreign.invalid', cookie)[0] != 403:
        raise RuntimeError('Member identity Origin gate failed')
    audit_path = '/admin/uye-kimligi/' + str(identity)
    if request(base, audit_path)[0] != 303:
        raise RuntimeError('Member identity audit requires authentication')
    status, headers, body = request(base, audit_path, cookie=cookie)
    if status != 200 or 'no-store' not in headers.get('Cache-Control','') or 'Yönetimde düzenleme'.encode() not in body:
        raise RuntimeError('Member identity audit UI failed')
    raw, member_csrf = secrets.token_hex(32), secrets.token_hex(32)
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db, db:
        db.execute('INSERT INTO member_sessions VALUES(?,?,?,0)', (hashlib.sha256(raw.encode()).hexdigest(),identity,member_csrf))
    member_cookie = 'arena_member=' + raw
    status, _, body = request(base, '/hesabim', cookie=member_cookie)
    found = re.search(r'name="version" value="([1-9][0-9]*)"', body.decode())
    if status != 200 or not found or int(found[1]) != fresh:
        raise RuntimeError('Account form must capture its identity version')
    # A concurrent administrator update must invalidate the open self-service form.
    if request(base, '/api/manage', {**fields,'version':fresh,'display_name':'Concurrent admin'}, 'https://arenaturka.com', cookie)[0] != 303:
        raise RuntimeError('Concurrent member fixture save failed')
    profile = {'action':'profile','csrf':member_csrf,'version':fresh,'display_name':'Preserved profile input'}
    status, _, body = request(base, '/hesabim', profile, 'https://arenaturka.com', member_cookie)
    if status != 409 or b'Preserved profile input' not in body or ('name="version" value="'+str(fresh)+'"').encode() not in body:
        raise RuntimeError('Stale profile must retain input and original version')
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
        current = db.execute('SELECT version FROM member_identity_versions WHERE member_id=?', (identity,)).fetchone()[0]
        if db.execute('SELECT display_name FROM members WHERE id=?',(identity,)).fetchone()[0] != 'Concurrent admin':
            raise RuntimeError('Stale member write changed the winner')
        if db.execute("SELECT count(*) FROM member_identity_audit WHERE member_id=? AND operation='admin-update'",(identity,)).fetchone()[0] != 2:
            raise RuntimeError('Rejected member writes must not append success audit')
    if request(base, '/hesabim', {**profile,'version':current}, 'https://arenaturka.com', member_cookie)[0] != 303:
        raise RuntimeError('Fresh account profile save failed')
    if request(base, '/api/manage', {**fields,'version':current}, 'https://arenaturka.com', cookie)[0] != 409:
        raise RuntimeError('Self-service write did not invalidate the admin editor')
    print('PASS HTTP member identity conflicts, profile input preservation, audit access, Origin and CSRF', flush=True)
    # The new catalog is exercised only on the disposable candidate database.
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
        avatar_version = db.execute('SELECT version FROM member_identity_versions WHERE member_id=?', (identity,)).fetchone()[0]
    avatar = {'action':'avatar','csrf':member_csrf,'version':avatar_version,'avatar':'lara'}
    for origin, token in [('https://foreign.invalid', member_csrf), ('https://arenaturka.com', 'invalid')]:
        if request(base, '/hesabim', {**avatar,'csrf':token}, origin, member_cookie)[0] != 403:
            raise RuntimeError('Avatar Origin/CSRF guard failed')
    if request(base, '/hesabim', avatar, 'https://arenaturka.com', member_cookie)[0] != 303:
        raise RuntimeError('Avatar selection failed')
    status, _, body = request(base, '/hesabim', {**avatar,'avatar':'sonic'}, 'https://arenaturka.com', member_cookie)
    if status != 409 or not re.search(rb'value="sonic"[^>]*checked', body):
        raise RuntimeError('Stale avatar must retain its submitted selection')
    status, _, body = request(base, '/hesabim', cookie=member_cookie)
    if status != 200 or body.count(b'/tema/avatars/thumbs/25.jpg.webp') < 3:
        raise RuntimeError('Selected avatar missing from account/header/catalog')
    accordion = re.search(rb'<details[^>]*id="avatar-picker"[^>]*>', body)
    if not accordion or re.search(rb'\sopen(?:[\s=>])', accordion[0]):
        raise RuntimeError('Avatar accordion must start closed')
    status, _, body = request(base, '/profil/' + login)
    if status != 200 or b'/tema/avatars/25.jpg' not in body:
        raise RuntimeError('Public profile did not resolve the selected avatar')
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
        current = db.execute('SELECT version FROM member_identity_versions WHERE member_id=?', (identity,)).fetchone()[0]
    if request(base, '/hesabim', {**avatar,'version':current,'avatar':'unknown'}, 'https://arenaturka.com', member_cookie)[0] != 400:
        raise RuntimeError('Unknown avatar was accepted')
    status, _, body = request(base, '/hesabim', {**avatar,'version':current,'avatar':''}, 'https://arenaturka.com', member_cookie)
    if status != 400:
        raise RuntimeError('Empty avatar selection was accepted')
    accordion = re.search(rb'<details[^>]*id="avatar-picker"[^>]*>', body)
    if not accordion or not re.search(rb'\sopen(?:[\s=>])', accordion[0]):
        raise RuntimeError('Rejected avatar form must remain expanded')
    if b'Varsay\xc4\xb1lan avatar' in body:
        raise RuntimeError('Removed default avatar option is still rendered')
    print('PASS HTTP avatar selection, header/profile propagation, stale form and nonempty catalog validation', flush=True)



def verify_previous_member_writes(base, data, cookie, csrf):
    identity = member_fixture(data, secrets.token_hex(4))
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
        login, email = db.execute('SELECT login,email FROM members WHERE id=?',(identity,)).fetchone()
        version = db.execute('SELECT version FROM member_identity_versions WHERE member_id=?',(identity,)).fetchone()[0]
    fields = {'action':'update-member','id':identity,'login':login,'email':email,'display_name':'Previous reader identity write','group_id':0,'version':version,'csrf':csrf}
    if request(base,'/api/manage',fields,'https://arenaturka.com',cookie)[0] != 303:
        raise RuntimeError('Previous image member write failed')
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
        current = db.execute('SELECT version FROM member_identity_versions WHERE member_id=?',(identity,)).fetchone()[0]
        audit = db.execute('SELECT fields FROM member_identity_audit WHERE member_id=? AND version=?',(identity,current)).fetchone()
        if current <= version or not audit or 'display_name' not in json.loads(audit[0]):
            raise RuntimeError('Previous image member write was not captured by identity triggers')
    print('PASS previous image member writes advance identity version and audit', flush=True)
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db, db:
        image_bytes = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=') + secrets.token_bytes(16)
        media_key = hashlib.sha256(image_bytes).hexdigest()
        db.execute("INSERT OR IGNORE INTO media(filename,sha256,mime,size,created_at,cloudinary_url) VALUES(?,?,'image/png',?,1,?)", (media_key+'.png',media_key,len(image_bytes),'https://res.cloudinary.com/dr0lghkx2/image/upload/v1/arenaturka/astro/release-avatar.png'))
        media_id = db.execute('SELECT id FROM media WHERE sha256=? ORDER BY id LIMIT 1',(media_key,)).fetchone()[0]
        db.execute("INSERT INTO member_avatar_presets VALUES(?,'lara')", (identity,))
        current = db.execute('SELECT version FROM member_identity_versions WHERE member_id=?',(identity,)).fetchone()[0]
    boundary = 'ArenaAvatar' + secrets.token_hex(12)
    multipart = b''
    for key, value in {**fields,'version':current}.items():
        multipart += ('--'+boundary+'\r\nContent-Disposition: form-data; name="'+key+'"\r\n\r\n'+str(value)+'\r\n').encode()
    multipart += ('--'+boundary+'\r\nContent-Disposition: form-data; name="avatar_file"; filename="avatar.png"\r\nContent-Type: image/png\r\n\r\n').encode()+image_bytes+('\r\n--'+boundary+'--\r\n').encode()
    if request(base,'/api/manage',multipart,'https://arenaturka.com',cookie,{'Content-Type':'multipart/form-data; boundary='+boundary})[0] != 303:
        raise RuntimeError('Previous image custom avatar assignment failed')
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
        if db.execute('SELECT 1 FROM member_avatar_presets WHERE member_id=?',(identity,)).fetchone():
            raise RuntimeError('Previous image custom avatar did not clear the preset')
        if db.execute('SELECT media_id FROM member_avatars WHERE member_id=?',(identity,)).fetchone()[0] != media_id:
            raise RuntimeError('Previous image custom avatar was not retained')
    print('PASS previous image custom avatar overrides the preserved preset through migration triggers', flush=True)



def password_capacity_status(base, cookie):
    status, _, body = request(base, '/api/password-capacity', cookie=cookie)
    if status != 200:
        raise RuntimeError('Password capacity requires an authenticated status endpoint')
    state = json.loads(body)
    if state.get('limits') != {'active':1,'waiting':8,'timeoutMs':2500} or state.get('active',99)>1 or state.get('waiting',99)>8:
        raise RuntimeError('Password capacity exceeded its shared limits')
    return state


def verify_password_capacity(base, data, cookie, container):
    if not container.startswith('arenaturka-release-check-'):
        raise RuntimeError('Password load tests require a disposable candidate container')
    if request(base, '/api/password-capacity')[0] != 401:
        raise RuntimeError('Password status endpoint must require authentication')
    state = password_capacity_status(base, cookie)
    if not state.get('ready') or state.get('pid') == state.get('webPid'):
        raise RuntimeError('Password computation must run outside the web process')
    status, headers, body = request(base, '/giris')
    form = re.search(r'name="csrf" value="([a-f0-9]{64})"', body.decode())
    auth_cookie = re.search(r'arena_auth_form=([a-f0-9]{64})', '\n'.join(headers.get_all('Set-Cookie') or []))
    if status != 200 or not form or not auth_cookie:
        raise RuntimeError('Password load fixture could not capture the real login form')
    from concurrent.futures import ThreadPoolExecutor
    from urllib.parse import urlsplit, urlencode
    import http.client
    address = urlsplit(base)
    member_cookie = 'arena_auth_form=' + auth_cookie[1]
    stamp = secrets.token_hex(4)
    def submit(index):
        admin = index % 3 == 0
        fields = {'username':'absent-'+stamp,'password':'synthetic password 123'} if admin else {'action':'login','csrf':form[1],'email':'absent-'+stamp+str(index)+'@example.test','password':'synthetic password 123'}
        return request(base, '/api/login' if admin else '/giris', fields, 'https://arenaturka.com', member_cookie,
                       extra_headers={'X-Real-IP':'198.51.100.'+str(index+1)})[0]
    def signal(pid, value):
        if not isinstance(pid, int) or pid <= 0:
            raise RuntimeError('Password candidate signal requires a positive worker PID')
        command('docker','exec',container,'node','-e','process.kill(Number(process.argv[1]),process.argv[2])',str(pid),value)
    def wait_state(predicate):
        for _ in range(100):
            current=password_capacity_status(base,cookie)
            if predicate(current):return current
            time.sleep(.02)
        raise RuntimeError('Password worker did not recover within the candidate check')
    paused=state['pid']
    try:
        signal(paused,'SIGSTOP')
        with ThreadPoolExecutor(max_workers=24) as pool:
            futures=[pool.submit(submit,i) for i in range(24)]
            wait_state(lambda s:s['active']==1 and s['waiting']==8 and s['counts']['rejected']>0)
            # This GET must complete while the computation process remains paused.
            if request(base,'/giris')[0] != 200:
                raise RuntimeError('Public HTTP stopped responding during password saturation')
            signal(paused,'SIGCONT');paused=None
            results=[future.result() for future in futures]
        if 503 not in results or any(status not in (303,401,503) for status in results):
            raise RuntimeError('Password saturation did not fail fast and recover cleanly')
        # Test real socket cancellation of queued and active HTTP work. No
        # plaintext password or authentication secret is stored in a job table.
        state=wait_state(lambda s:s['active']==0 and s['waiting']==0 and s['ready'] and s['pid']>0)
        paused=state['pid'];cancelled=state['counts']['cancelled']
        signal(paused,'SIGSTOP')
        def open_login(index):
            connection=http.client.HTTPConnection(address.hostname,address.port,timeout=10)
            connection.request('POST','/giris',urlencode({'action':'login','csrf':form[1],'email':'cancel-'+stamp+str(index)+'@example.test','password':'synthetic password 123'}),
                               {'Host':'arenaturka.com','X-Forwarded-Proto':'https','Origin':'https://arenaturka.com','Content-Type':'application/x-www-form-urlencoded','Cookie':member_cookie,'X-Real-IP':'203.0.113.'+str(index+1)})
            return connection
        first=open_login(1);wait_state(lambda s:s['active']==1)
        second=open_login(2);wait_state(lambda s:s['waiting']==1)
        second.close();wait_state(lambda s:s['waiting']==0 and s['counts']['cancelled']>cancelled)
        first.close();wait_state(lambda s:s['pid']!=paused and s['ready'] and s['active']==0 and s['waiting']==0)
        paused=None
        # Real process failure is independent from request cancellation.
        previous=password_capacity_status(base,cookie)['pid'];signal(previous,'SIGKILL')
        wait_state(lambda s:s['ready'] and s['pid']!=previous)
        salt=secrets.token_hex(16)
        digest=hashlib.scrypt(b'synthetic password 123',salt=salt.encode(),n=16384,r=8,p=1,dklen=64,maxmem=64*1024*1024).hex()
        with closing(sqlite3.connect(data / 'arena.sqlite')) as db, db:
            db.execute('INSERT INTO admins(username,password_hash) VALUES(?,?)',('password-fixture-'+stamp,salt+':'+digest))
        status, headers, _ = request(base,'/api/login',{'username':'password-fixture-'+stamp,'password':'synthetic password 123'},'https://arenaturka.com',
                                     extra_headers={'X-Real-IP':'198.51.100.240'})
        if status != 303 or headers.get('Location')!='/admin' or not any('arena_admin=' in value for value in headers.get_all('Set-Cookie') or []):
            raise RuntimeError('Valid login did not recover after password worker restart')
        final=password_capacity_status(base,cookie)
        if final['counts']['peakWaiting']>8 or final['counts']['peakActive']>1:
            raise RuntimeError('Password load exceeded bounded capacity')
        print('PASS HTTP shared password capacity, responsive public route, disconnect cancellation and process recovery',flush=True)
    finally:
        if paused:
            try:signal(paused,'SIGCONT')
            except Exception:pass


def database_capacity_status(base, cookie):
    status, headers, body = request(base, '/api/database-capacity', cookie=cookie)
    if status != 200 or 'no-store' not in headers.get('Cache-Control',''):
        raise RuntimeError('Database capacity requires authenticated private status')
    state = json.loads(body)
    if state.get('busyTimeoutMs') != 0:
        raise RuntimeError('Web SQLite must never wait synchronously for a lock')
    for key, capacity in [('writes',32),('errors',128)]:
        value=state.get(key,{})
        if value.get('limits') != {'capacity':capacity,'timeoutMs':1000,'maxAttempts':12} or value.get('active',99)+value.get('waiting',99)>capacity:
            raise RuntimeError('Database admission exceeds its bounded capacity')
    return state


def verify_database_contention(base, data, cookie, csrf, container):
    if not container.startswith('arenaturka-release-check-'):
        raise RuntimeError('Database lock tests require a disposable candidate container')
    if request(base,'/api/database-capacity')[0] != 401:
        raise RuntimeError('Database status endpoint must require authentication')
    from concurrent.futures import ThreadPoolExecutor
    from urllib.parse import urlsplit, urlencode
    import http.client
    state=database_capacity_status(base,cookie)
    stamp=secrets.token_hex(5)
    with closing(sqlite3.connect(data / 'arena.sqlite',isolation_level=None)) as db:
        identity=db.execute("INSERT INTO pages(title,slug,content,status,created_at,updated_at) VALUES(?,?,?,'draft',1,1)",('Database fixture','database-'+stamp,'<p>Fixture</p>')).lastrowid
        def version():return db.execute("SELECT version FROM content_versions WHERE kind='page' AND entity_id=?",(identity,)).fetchone()[0]
        def fields(action, expected):return {'action':action,'id':identity,'version':expected,'csrf':csrf}
        def wait_state(predicate):
            for _ in range(80):
                current=database_capacity_status(base,cookie)
                if predicate(current):return current
                time.sleep(.01)
            raise RuntimeError('Database admission did not reach its expected state')
        def responsive(path, expected):
            started=time.monotonic();status,_,_=request(base,path)
            if status != expected or time.monotonic()-started>=1:
                raise RuntimeError('Public HTTP or error logging blocked behind a SQLite writer')
        with ThreadPoolExecutor(max_workers=40) as pool:
            # Release a short writer lock: a real versioned mutation commits once.
            before=version();db.execute('BEGIN IMMEDIATE')
            pending=pool.submit(request,base,'/api/manage',fields('trash-page',before),'https://arenaturka.com',cookie)
            try:
                wait_state(lambda s:s['writes']['active']==1)
                responsive('/giris',200)
                diagnostics=database_capacity_status(base,cookie)['errors']
                responsive('/database-missing-'+stamp,404)
                after_missing=database_capacity_status(base,cookie)['errors']
                if after_missing.get('ignoredNotFound',0)!=diagnostics.get('ignoredNotFound',0)+1 or after_missing['counts']['accepted']!=diagnostics['counts']['accepted']:
                    raise RuntimeError('HTTP 404 traffic must not consume diagnostic write capacity')
                db.execute('COMMIT')
            finally:
                if db.in_transaction:db.execute('ROLLBACK')
            if pending.result()[0]!=303 or version()!=before+1:
                raise RuntimeError('Database retry failed to commit exactly one version')
            # Same transaction guard is checked again after contention, never refreshed.
            captured=version();db.execute('BEGIN IMMEDIATE')
            pending=pool.submit(request,base,'/api/manage',fields('restore-page',captured),'https://arenaturka.com',cookie)
            try:
                wait_state(lambda s:s['writes']['active']==1)
                db.execute('UPDATE pages SET title=? WHERE id=?',('Concurrent winner',identity));db.execute('COMMIT')
            finally:
                if db.in_transaction:db.execute('ROLLBACK')
            if pending.result()[0]!=409 or version()!=captured+1 or db.execute('SELECT status FROM pages WHERE id=?',(identity,)).fetchone()[0]!='trash':
                raise RuntimeError('Waiting writer overwrote a newer version')
            # Sustained lock: bounded admission and deadline fail without partial saves.
            before=version();baseline=database_capacity_status(base,cookie)['writes']['counts'];db.execute('BEGIN IMMEDIATE')
            def login(index):
                return request(base,'/api/login',{'username':'absent-'+stamp,'password':'synthetic password 123'},'https://arenaturka.com',
                               extra_headers={'X-Real-IP':'198.18.1.'+str(index+1)})[0]
            try:
                started=time.monotonic();futures=[pool.submit(login,index) for index in range(40)]
                wait_state(lambda s:s['writes']['counts']['rejected']>baseline['rejected'])
                responsive('/giris',200);responsive('/database-missing-again-'+stamp,404)
                results=[f.result() for f in futures]
                elapsed=time.monotonic()-started
                if any(status!=503 for status in results) or elapsed>=3:
                    statuses={status:results.count(status) for status in set(results)}
                    raise RuntimeError(f'Locked database did not bound admission and deadlines: statuses={statuses}, elapsed={elapsed:.3f}s')
                if version()!=before or db.execute("SELECT count(*) FROM login_attempts WHERE ip LIKE '198.18.1.%'").fetchone()[0]:
                    raise RuntimeError('Timed-out database request persisted a partial mutation')
            finally:db.execute('ROLLBACK')
            # A real socket close cancels active backoff and queued work.
            db.execute('BEGIN IMMEDIATE');connections=[]
            try:
                address=urlsplit(base);count=database_capacity_status(base,cookie)['writes']['counts']['cancelled']
                for index in range(2):
                    c=http.client.HTTPConnection(address.hostname,address.port,timeout=10)
                    c.request('POST','/api/login',urlencode({'username':'cancel-'+stamp,'password':'synthetic password 123'}),{'Host':'arenaturka.com','X-Forwarded-Proto':'https','Origin':'https://arenaturka.com','Content-Type':'application/x-www-form-urlencoded','X-Real-IP':'198.18.2.'+str(index+1)})
                    connections.append(c)
                    wait_state(lambda s:s['writes']['active']+s['writes']['waiting']==index+1)
                connections[1].close();wait_state(lambda s:s['writes']['counts']['cancelled']>=count+1)
                connections[0].close();wait_state(lambda s:s['writes']['counts']['cancelled']>=count+2 and s['writes']['active']==0)
            finally:
                for connection in connections:connection.close()
                db.execute('ROLLBACK')
            if request(base,'/api/manage',fields('restore-page',version()),'https://arenaturka.com',cookie)[0]!=303:
                raise RuntimeError('Database writes did not recover after lock release')
            if db.execute("SELECT count(*) FROM login_attempts WHERE ip LIKE '198.18.2.%'").fetchone()[0]:
                raise RuntimeError('Cancelled database request executed after recovery')
        final=database_capacity_status(base,cookie)
        if final['writes']['counts']['peakPending']>32 or final['errors']['counts']['peakPending']>128:
            raise RuntimeError('Database or error queue exceeded capacity')
    print('PASS HTTP SQLite contention, responsive public/error routes, bounded retry/deadline, conflicts, disconnect cancellation and recovery',flush=True)


def assert_no_new_recount_job(db, after_id):
    # Autonomous game-cycle jobs may run while HTTP admission is tested. Only
    # recount is submitted by this expired request, including already-finished jobs.
    if db.execute("SELECT 1 FROM background_jobs WHERE id>? AND operation='recount' LIMIT 1", (after_id,)).fetchone():
        raise RuntimeError('Expired administrator request enqueued background work')


def verify_admin_elevation(base, data):
    if not base.startswith('http://127.0.0.1:'):
        raise RuntimeError('Elevation fault checks require an isolated candidate')
    raw, csrf, salt = secrets.token_hex(32), secrets.token_hex(32), secrets.token_hex(16)
    password = 'synthetic elevation password 123'
    hashed = salt + ':' + hashlib.scrypt(password.encode(), salt=salt.encode(), n=32768, r=8, p=1, dklen=64, maxmem=64*1024*1024).hex()
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db, db:
        member_id = db.execute("INSERT INTO members(login,display_name,email,registered_at,role,source_active) VALUES(?,?,?,1,'admin',1)",
                               ('elevation-'+raw, 'Release admin', raw+'@example.test')).lastrowid
        db.execute('INSERT INTO member_credentials VALUES(?,?,?,1)', (member_id, hashed, raw+'@example.test'))
        db.execute('INSERT INTO member_sessions VALUES(?,?,?,0)', (hashlib.sha256(raw.encode()).hexdigest(), member_id, csrf))
    cookie='arena_member='+raw
    fields={'csrf': csrf, 'password': password}
    if request(base,'/api/jobs?kind=maintenance',cookie=cookie)[0]!=401 or request(base,'/admin',cookie=cookie)[0]!=303:
        raise RuntimeError('Persistent membership bypassed fresh administrator verification')
    if request(base,'/admin/dogrula',cookie=cookie)[0]!=200:
        raise RuntimeError('Administrator reauthentication form unavailable')
    if request(base,'/admin/dogrula',dict(fields,csrf='invalid'),'https://arenaturka.com',cookie)[0]!=403:
        raise RuntimeError('Administrator reauthentication accepted invalid CSRF')
    if request(base,'/admin/dogrula',fields,'https://foreign.invalid',cookie)[0]!=403:
        raise RuntimeError('Administrator reauthentication accepted foreign Origin')
    if request(base,'/admin/dogrula',fields,'https://arenaturka.com',cookie)[0]!=303 or request(base,'/api/jobs?kind=maintenance',cookie=cookie)[0]!=200:
        raise RuntimeError('Fresh administrator password did not grant panel access')
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db, db:
        duration=db.execute('SELECT expires_at-verified_at FROM admin_elevations WHERE session_hash=?',(hashlib.sha256(raw.encode()).hexdigest(),)).fetchone()[0]
        if duration!=43200:raise RuntimeError('Administrator elevation must last exactly 12 hours')
        db.execute('UPDATE admin_elevations SET verified_at=1,expires_at=2 WHERE session_hash=?',(hashlib.sha256(raw.encode()).hexdigest(),))
    status,_,body=request(base,'/api/manage',{'action':'save-page','csrf':csrf,'title':'Unsaved editor content'},'https://arenaturka.com',cookie,{'Accept':'application/json'})
    if status!=401 or json.loads(body).get('ok') is not False:
        raise RuntimeError('Expired editor save must return JSON 401 without redirect')
    if request(base,'/hesabim',cookie=cookie)[0]!=200:
        raise RuntimeError('Expired administration unexpectedly revoked normal membership')
    if request(base,'/admin/dogrula',fields,'https://arenaturka.com',cookie)[0]!=303:
        raise RuntimeError('Administrator reauthentication did not recover')
    # Hold a writer lock so expiry occurs after HTTP authorization but before a write retry.
    from concurrent.futures import ThreadPoolExecutor
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db:
        db.execute('BEGIN IMMEDIATE')
        before_job_id=db.execute('SELECT coalesce(max(id),0) FROM background_jobs').fetchone()[0]
        with ThreadPoolExecutor(max_workers=1) as pool:
            baseline=database_capacity_status(base,cookie)['writes']['counts']['retries']
            future=pool.submit(request,base,'/api/maintenance',{'operation':'recount','csrf':csrf},'https://arenaturka.com',cookie)
            try:
                for attempt in range(40):
                    state=database_capacity_status(base,cookie)
                    if state['writes']['active'] and state['writes']['counts']['retries']>baseline:break
                    time.sleep(.01)
                else:raise RuntimeError('Administrator write did not reach a database lock retry')
                db.execute('UPDATE admin_elevations SET verified_at=1,expires_at=2 WHERE session_hash=?',(hashlib.sha256(raw.encode()).hexdigest(),))
                db.commit()
                status=future.result(timeout=5)[0]
                if status!=401:
                    raise RuntimeError(f'Queued administrator write returned HTTP {status} after expiry')
                assert_no_new_recount_job(db, before_job_id)
            finally:
                if db.in_transaction:db.rollback()
    if request(base,'/admin/dogrula',fields,'https://arenaturka.com',cookie)[0]!=303:
        raise RuntimeError('Administrator access did not recover after queued expiry')
    with closing(sqlite3.connect(data / 'arena.sqlite')) as db, db:
        db.execute("UPDATE members SET role='member' WHERE id=?",(member_id,))
    if request(base,'/api/jobs?kind=maintenance',cookie=cookie)[0]!=401:
        raise RuntimeError('Role removal did not revoke administration')
    print('PASS real HTTP administrator elevation, 12h expiry, CSRF/Origin, JSON editor preservation and revocation',flush=True)


def isolated_session(data, name):
    """Insert a disposable administrator and short session into an isolated database copy."""
    with closing(sqlite3.connect(data / 'arena.sqlite')) as copy, copy:
        token, csrf = secrets.token_hex(32), secrets.token_hex(32)
        admin_id = copy.execute("INSERT INTO admins(username,password_hash) VALUES(?,?)",
                               (name, 'disabled')).lastrowid
        copy.execute('INSERT INTO sessions VALUES(?,?,?,?)',
                     (hashlib.sha256(token.encode()).hexdigest(), admin_id, csrf, int(time.time()) + 600))
        owner = copy.execute("SELECT id FROM members WHERE id=1 AND role='admin' AND source_active=1").fetchone()
        if not owner:
            raise RuntimeError('Isolated owner fixture requires the existing active founder')
        token_hash = hashlib.sha256(token.encode()).hexdigest()
        version = copy.execute('SELECT version FROM member_identity_versions WHERE member_id=1 AND deleted=0').fetchone()[0]
        now = int(time.time())
        copy.execute('INSERT INTO member_sessions VALUES(?,1,?,?)', (token_hash, csrf, now + 600))
        copy.execute('INSERT INTO admin_elevations VALUES(?,?,?,?)', (token_hash, version, now, now + 600))
    return token, csrf, admin_id


def start_isolated_container(image, data, name, layout="all"):
    # Match the Compose runtime limit for full-library worker checks.
    command('docker', 'run', '-d', '--name', name, '--memory', WEB_LIMIT[layout],
            '-e', 'ARENA_LAYOUT=' + layout,
            *(['-e', 'ARENA_PASSWORD_HEALTH_DIR=/tmp'] if layout == TARGET else []),
            '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true',
            '--pids-limit', '128', '--tmpfs', '/tmp:rw,noexec,nosuid,size=64m,mode=1777',
            '-p', '127.0.0.1::4321', '-v', str(data) + ':/data',
            '-e', 'SITE_ENV=production', '-e', 'PUBLIC_SITE_URL=https://arenaturka.com',
            '-e', 'SERVER_BACKUPS=off', image)
    port = inspect('container', name)['NetworkSettings']['Ports']['4321/tcp'][0]['HostPort']
    return 'http://127.0.0.1:' + port


def stop_isolated_container(name):
    # Graceful shutdown avoids leaving a live worker lease for the old image.
    subprocess.run(['docker', 'stop', '-t', '12', name], stdout=subprocess.DEVNULL, check=False)
    subprocess.run(['docker', 'rm', '-f', name], stdout=subprocess.DEVNULL, check=False)


def verify_recount(base, data, csrf, cookie):
    with closing(sqlite3.connect(data / 'arena.sqlite')) as connection, connection:
        previous_job = connection.execute('SELECT coalesce(max(id),0) FROM background_jobs').fetchone()[0]
    status, _, body = request(base, '/api/maintenance',
                              {'operation': 'recount', 'csrf': csrf},
                              'https://arenaturka.com', cookie)
    if status not in (202, 303):
        raise RuntimeError('Worker enqueue failed')
    # The native POST redirects; poll the authenticated status contract.
    for attempt in range(80):
        status, _, body = request(base, '/api/jobs?kind=maintenance', cookie=cookie)
        jobs = json.loads(body)['jobs'] if status == 200 else []
        found = next((job for job in jobs if job['operation'] == 'recount' and int(job['id']) > previous_job), None)
        if found and found['status'] == 'succeeded':
            break
        if found and found['status'] == 'failed':
            raise RuntimeError('Isolated worker job failed')
        time.sleep(.25)
    else:
        raise RuntimeError('Isolated worker did not complete its job')
    print('PASS separate worker, durable queue and completed job', flush=True)
    return previous_job


def isolated_worker_gate(image, data, layout='seo'):
    if data.resolve().parent != Path('/run/arenaturka_release') or data.is_symlink() or not data.name.startswith('arena-release-'):
        raise RuntimeError('Worker failure test requires isolated release data')
    web = 'arenaturka-release-check-' + secrets.token_hex(5)
    token, csrf, _ = isolated_session(data, web)
    cookie = 'arena_admin=' + token + '; arena_member=' + token
    started = []
    try:
        base = start_isolated_container(image, data, web, layout)
        ready(base)
        ready_runtime(web)
        command('docker', 'exec', web, 'node', 'scripts/check-runtime-isolation.mjs', 'web')
        before = inspect('container', web)['State']['StartedAt']
        for role in standalone(layout):
            name = web + '-' + role
            memory, args = WORKERS[role]
            started.append(name)
            command('docker', 'run', '-d', '--init', '--name', name, '--memory', memory,
                    '--network', 'none', '--read-only', '--cap-drop', 'ALL',
                    '--security-opt', 'no-new-privileges:true', '--pids-limit', '128' if role == 'background' else '32',
                    '--tmpfs', '/tmp:rw,noexec,nosuid,size=' + ('64m' if role == 'background' else '8m') + ',mode=1777',
                    '-v', str(data) + ':/data', '-e', 'ARENA_SCHEMA_PREPARED=1',
                    '-e', 'ARENA_ROLE=' + role, '-e', 'SERVER_BACKUPS=off', '-e', 'SITE_ENV=production',
                    '-e', 'PUBLIC_SITE_URL=https://arenaturka.com', image, 'node', *args)
            ready_runtime(name)
            command('docker', 'exec', name, 'node', 'scripts/check-runtime-isolation.mjs', role)
        for role in standalone(layout):
            name = web + '-' + role
            command('docker', 'kill', name)
            smoke(base)
            ready_runtime(web)
            command('docker', 'start', name)
            ready_runtime(name)
            if inspect('container', web)['State']['StartedAt'] != before:
                raise RuntimeError(role + ' crash restarted web')
            print('PASS isolated failure, continued HTTP and recovery: ' + role, flush=True)
        verify_recount(base, data, csrf, cookie)
        for name in started:
            ready_runtime(name)
    finally:
        for name in reversed(started):
            stop_isolated_container(name)
        stop_isolated_container(web)


def isolated_media_gate(image, data, previous=False):
    """Media metadata gate on its own container and upgraded database copy.

    The media worker rescans the whole library. Run it without another
    isolated runtime competing for CPU and database I/O.
    """
    name = 'arenaturka-release-media-' + secrets.token_hex(5)
    token, csrf, _ = isolated_session(data, name)
    try:
        base = start_isolated_container(image, data, name)
        ready(base)
        smoke(base)
        ready_runtime(name)
        cookie = 'arena_admin=' + token + '; arena_member=' + token
        if previous:
            verify_previous_media_writes(base, data, cookie, csrf)
        else:
            verify_media_conflicts(base, data, cookie, csrf)
    finally:
        stop_isolated_container(name)


def isolated_capacity_tests(image):
    """Run synthetic unit gates before starting the copied site's background workers.

    Real HTTP capacity/process/contention gates still run against the full runtime.
    Keep every assertion and deadline unchanged; only remove unrelated CPU work.
    """
    for script in ('password-capacity', 'database-admission'):
        command('docker', 'run', '--rm', '--network', 'none', '--memory', '384m',
                '--pids-limit', '128', '--cap-drop', 'ALL',
                '--security-opt', 'no-new-privileges:true', image,
                'node', '--test', 'scripts/' + script + '.test.mjs', stream=True)


def wait_isolated_catalog_completion(data, timeout=600):
    """Require the candidate to finish copied catalog work before rollback checks.

    Do not cancel, reschedule or mark any work complete in SQL. The candidate's
    real worker must drain it. The subsequent old-image queue deadline and all
    compatibility assertions remain unchanged.
    """
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        with closing(sqlite3.connect('file:' + str(data / 'arena.sqlite') + '?mode=ro', uri=True, timeout=1)) as db:
            runtime = db.execute('SELECT catalog_epoch,applied_epoch,backfill_after,backfill_max FROM game_runtime WHERE id=1').fetchone()
            pending = db.execute("SELECT count(*) FROM game_match_state WHERE status='pending' AND next_at<=?", (int(time.time() * 1000),)).fetchone()[0]
            failed = db.execute("SELECT 1 FROM background_jobs WHERE operation='game-cycle' AND status='failed' LIMIT 1").fetchone()
        if failed:
            raise RuntimeError('Candidate catalog worker failed before rollback compatibility checks')
        if runtime and runtime[0] == runtime[1] and runtime[2] >= runtime[3] and not pending:
            print('PASS candidate completed copied catalog and pending matches before rollback checks', flush=True)
            return
        time.sleep(2)
    raise RuntimeError('Candidate did not finish copied catalog work before rollback compatibility checks')


def isolated_runtime(image, data, core_tests=True, fixtures=None, skip_media=False):
    """skip_media: the media gate runs separately (isolated_media_gate)."""
    if core_tests:
        isolated_capacity_tests(image)
    name = 'arenaturka-release-check-' + secrets.token_hex(5)
    token, csrf, admin_id = isolated_session(data, name)
    try:
        base = start_isolated_container(image, data, name)
        ready(base)
        smoke(base)
        if core_tests:
            verify_admin_elevation(base, data)
            command('docker','exec','-w','/app',name,'node','scripts/check-member-roles-http.mjs',stream=True)
            command('docker','exec','-w','/app',name,'node','scripts/check-post-likes-http.mjs',stream=True)
            command('docker', 'exec', '-w', '/app', name, 'node',
                    'scripts/check-production-build.mjs', stream=True)
            command('docker', 'exec', '-w', '/app', name, 'node', '--test',
                    'scripts/production-build.test.mjs', 'scripts/core.test.mjs', stream=True)
            command('docker','exec','-w','/app',name,'node','--test','scripts/mail-reliability.test.mjs',stream=True)
            command('docker','exec','-w','/app',name,'node','--test','scripts/contact-mail.test.mjs',stream=True)
            command('docker','exec','-w','/app',name,'node','scripts/check-contact-http.mjs',stream=True)
            command('docker','exec','-w','/app',name,'node','scripts/check-partnership-http.mjs',stream=True)
            command('docker','exec','-w','/app',name,'node','scripts/check-content-opportunities-http.mjs',stream=True)
            command('docker','exec','-w','/app',name,'node','scripts/check-cache-safety-http.mjs',stream=True)
            command('docker','exec','-e','ARENA_TEST_HTML_CACHE=1','-w','/app',name,'node','scripts/check-cache-safety-http.mjs',stream=True)
            command('docker','exec','-w','/app',name,'node','--test','scripts/member-identity.test.mjs',stream=True)
            verify_mail_status(base, cookie='arena_admin='+token, csrf=csrf)
            command('docker','exec',name,'node','scripts/check-mail-processes.mjs',stream=True)
        ready_runtime(name)
        cookie = 'arena_admin=' + token + '; arena_member=' + token
        previous_job = verify_recount(base, data, csrf, cookie)
        if core_tests:
            status, _, _ = request(base, '/api/maintenance', {'operation':'optimize','csrf':csrf}, 'https://arenaturka.com', cookie)
            if status not in (202,303):raise RuntimeError('Optimization enqueue failed')
            for attempt in range(120):
                status, _, body=request(base,'/api/jobs?kind=maintenance',cookie=cookie)
                found=next((j for j in json.loads(body).get('jobs',[]) if j['operation']=='optimize' and int(j['id'])>previous_job),None) if status==200 else None
                if found and found['status']=='failed':raise RuntimeError('Optimization failed')
                if found and found['status']=='succeeded':break
                time.sleep(.25)
            else:raise RuntimeError('Optimization timeout')
            result=found['result']
            if not result.get('incrementalVacuum') or not result.get('before',{}).get('bytes') or not result.get('after',{}).get('bytes') or result.get('reclaimedBytes',-1)<0:
                raise RuntimeError('Optimization measurements missing')
            status, _, body=request(base,'/admin/bakim',cookie=cookie)
            if status!=200 or 'Önceki veritabanı boyutu'.encode() not in body or 'Geri kazanılan alan'.encode() not in body:
                raise RuntimeError('Optimization results missing from maintenance UI')
            print('PASS authenticated optimization, real worker and rendered size results',flush=True)

        if request(base, '/admin', cookie=cookie)[0] not in (200, 301, 302, 303):
            raise RuntimeError('Authenticated admin check failed')
        if core_tests:
            html_before = html_generation(data)
            fixtures = verify_editor_conflicts(base, data, cookie, csrf)
            require_html_invalidation(data, html_before)
            verify_newsroom_drafts(base, data, cookie, csrf)
            verify_newsroom_media(base, data, cookie, csrf)
            verify_newsroom_token(base, data, cookie, csrf)
            verify_comment_moderation(base, data, cookie, csrf)
            verify_cache_invalidation(base, data, cookie, csrf)
            verify_albums(base, data, cookie, csrf, fixtures)
            if not skip_media:
                verify_media_conflicts(base, data, cookie, csrf)
            verify_member_conflicts(base, data, cookie, csrf)
            # Real capacity gates retain the complete web and worker runtime.
            command('docker','exec',name,'node','scripts/check-password-process.mjs',stream=True)
            verify_password_capacity(base,data,cookie,name)
            verify_database_contention(base,data,cookie,csrf,name)
        elif fixtures:
            verify_previous_content_writes(base, data, cookie, csrf, fixtures)
            verify_previous_album_writes(base, data, cookie, fixtures)
            if not skip_media:
                verify_previous_media_writes(base, data, cookie, csrf)
            verify_previous_member_writes(base, data, cookie, csrf)
        fields = {'action': 'logout', 'csrf': csrf}
        # Both rejections must leave the session available for the valid POST.
        if request(base, '/api/manage', fields, 'https://foreign.invalid', cookie)[0] != 403:
            raise RuntimeError('Foreign-origin POST was not rejected')
        if request(base, '/api/manage', {**fields, 'csrf': 'invalid'},
                   'https://arenaturka.com', cookie)[0] != 403:
            raise RuntimeError('Invalid CSRF was not rejected')
        if request(base, '/api/manage', fields, 'https://arenaturka.com', cookie)[0] != 303:
            raise RuntimeError('Valid same-origin POST failed')
        with closing(sqlite3.connect(data / 'arena.sqlite')) as connection, connection:
            if connection.execute('SELECT count(*) FROM sessions WHERE admin_id=?', (admin_id,)).fetchone()[0]:
                raise RuntimeError('POST did not persist its expected result')
        print('PASS isolated SQLite, authenticated POST, origin and CSRF checks', flush=True)
        if core_tests:
            wait_isolated_catalog_completion(data)
            ready_runtime(name)
        return fixtures
    finally:
        stop_isolated_container(name)


def overlap_gate(image, previous, data):
    if data.resolve().parent != Path('/run/arenaturka_release') or not data.name.startswith('arena-release-'):
        raise RuntimeError('Overlap test requires isolated storage')
    name = 'arenaturka-release-check-' + secrets.token_hex(5)
    token, _, _ = isolated_session(data, name)
    cookie = 'arena_admin=' + token + '; arena_member=' + token
    slots = {}
    try:
        for key, ref in [('blue',previous), ('green',image)]:
            container = name + '-' + key
            base = start_isolated_container(ref, data, container, TARGET)
            slots[container] = base
            ready(base)
            ready_runtime(container)
        for container, base in slots.items():
            smoke(base)
            ready_runtime(container)
            command('docker','exec',container,'node','scripts/check-password-process.mjs')
            if request(base, '/api/jobs?kind=maintenance', cookie=cookie)[0] != 200:
                raise RuntimeError('Shared session did not survive web overlap')
        print('PASS concurrent web slots, password health and shared session', flush=True)
    finally:
        for suffix in ('green','blue'):
            stop_isolated_container(name + '-' + suffix)


def isolated_verify(image, previous, root, wait_for_unit_tests=None):
    # logind removes UID-1000 POSIX shared-memory files on SSH logout. Use a
    # dedicated host-visible tmpfs so Docker sees the same isolated copies.
    with tempfile.TemporaryDirectory(prefix='arena-release-', dir='/run/arenaturka_release') as temporary:
        data = Path(temporary)
        with closing(sqlite3.connect('file:' + str(root / 'data/arena.sqlite') + '?mode=ro', uri=True)) as source, \
                closing(sqlite3.connect(data / 'arena.sqlite')) as copy:
            source.backup(copy)
            if copy.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
                raise RuntimeError('Isolated SQLite integrity check failed')
            maintenance = runpy.run_path(str(root / 'deploy/enable-incremental-vacuum.py'))
            with closing(sqlite3.connect(':memory:')) as converted:
                maintenance['convert'](copy, converted)
                converted.backup(copy)
            print('PASS incremental storage conversion preserves all values and schema', flush=True)
        lap('isolated-db-copy-and-conversion')
        os.chmod(data, 0o755)
        os.chown(data, 1000, 1000)
        os.chown(data / 'arena.sqlite', 1000, 1000)
        summary = verify_upgrade(image, data)
        lap('schema-upgrade-verification')
        if wait_for_unit_tests:
            wait_for_unit_tests()
            lap('python-release-unit-tests')
        # Avoid overlapping isolated runtimes during full-library media scans.
        # Preserve the separate upgraded copy for the candidate and previous media checks.
        with tempfile.TemporaryDirectory(prefix='arena-release-media-', dir='/run/arenaturka_release') as media_temporary:
            media_data = Path(media_temporary)
            with closing(sqlite3.connect(data / 'arena.sqlite')) as source, \
                    closing(sqlite3.connect(media_data / 'arena.sqlite')) as copy:
                source.backup(copy)
            os.chmod(media_data, 0o755)
            os.chown(media_data, 1000, 1000)
            os.chown(media_data / 'arena.sqlite', 1000, 1000)

            isolated_media_gate(image, media_data)
            isolated_media_gate(previous, media_data, previous=True)
            lap('media-gate-chain')
            fixtures = isolated_runtime(image, data, skip_media=True)
            lap('candidate-isolated-runtime-gates (media gate excluded)')
            # Same upgraded database, same auth/write/worker checks, immutable old ID.
            isolated_runtime(previous, data, core_tests=False, fixtures=fixtures, skip_media=True)
            lap('previous-image-runtime-gates (media gate excluded)')
            for layout in ('background', 'mail', 'payment'):
                isolated_worker_gate(image, data, layout)
                lap(layout + '-isolation-and-restart')
            command('docker', 'run', '--rm', '--network', 'none', '--memory', WEB_LIMIT[TARGET],
                    '--memory-swap', WEB_LIMIT[TARGET], '--read-only', '--cap-drop', 'ALL',
                    '--security-opt', 'no-new-privileges:true', '--tmpfs', '/tmp:rw,noexec,nosuid,size=64m,mode=1777',
                    '-v', str(data) + ':/data', '-e', 'ARENA_SCHEMA_PREPARED=1', '-e', 'ARENA_ISOLATED_RELEASE=1',
                    image, 'node', '--expose-gc', 'scripts/check-release-catalog.mjs', stream=True)
            lap('catalog-memory')
            overlap_gate(image, previous, data)
            lap('concurrent-web-slots')
            for checked in (data, media_data):
                command('docker', 'run', '--rm', '-v', str(checked) + ':/data', image,
                        'node', 'scripts/migrate.mjs', '--check')
        print('PASS previous image compatibility on the upgraded database', flush=True)
        return summary


def cleanup_plan(images, keep):
    refs = []
    for image in images:
        if image['Id'] in keep:
            continue
        tags = image.get('RepoTags') or []
        owned_tags = [tag for tag in tags if tag.startswith(REPOSITORY + ':')]
        refs.extend(owned_tags)
        labels = image.get('Config', {}).get('Labels') or {}
        if not tags and labels.get('ai.arenaturka.application') == 'astro':
            refs.append(image['Id'])
    return refs


def cleanup(current, previous, container=CONTAINER):
    # Never remove rollback images simply because Docker calls them "unused".
    if inspect('container', container)['Image'] != current:
        raise RuntimeError('Running image changed before cleanup; nothing removed')
    inspect('image', previous)
    ids = command('docker', 'image', 'ls', '-aq', '--no-trunc').splitlines()
    images = [inspect('image', item) for item in sorted(set(ids))]
    for ref in cleanup_plan(images, {current, previous}):
        # No --force: images referenced by any other container remain protected.
        result = subprocess.run(['docker', 'image', 'rm', ref], check=False)
        if result.returncode:
            print('Image retained because Docker refused removal: ' + ref, flush=True)
    # BuildKit cache is independent of runtime image retention. In-use records
    # remain protected by BuildKit; --force only disables its interactive prompt.
    output = command('docker', 'buildx', 'prune', '--force', '--max-used-space', '1GB')
    print('Build cache cleanup: ' + (output.splitlines()[-1] if output else 'complete'), flush=True)


def switch(root, old_compose, new_image, new_id, old_id, verify, layout="all"):
    if root.resolve() == ROOT:
        raise RuntimeError('In-place switching is disabled in production')
    # Runtime image selection is deliberately outside the versioned source tree.
    if (root / 'compose.yaml').read_text() != old_compose:
        raise RuntimeError('Compose changed before switch')
    previous_layout = runtime_config(root)[1]
    try:
        for step in stages(previous_layout, layout):
            stop_separate_workers(root)
            write_runtime_image(root, new_image, step)
            compose_up(root)
            if inspect('container', CONTAINER)['Image'] != new_id:
                raise RuntimeError('Compose did not start the candidate image')
            verify()
            print('PASS verified production layout ' + step, flush=True)
    except BaseException:
        # Pin rollback to the immutable image ID, even if its old tag was moved.
        stop_separate_workers(root)
        write_runtime_image(root, old_id, previous_layout)
        compose_up(root)
        ready('http://127.0.0.1:14321')
        if inspect('container', CONTAINER)['Image'] != old_id:
            raise RuntimeError('Rollback image verification failed')
        print('ROLLED BACK to previous image; persistent data retained', flush=True)
        raise


def available_kib():
    return int(re.search(r'MemAvailable:\s+(\d+)', Path('/proc/meminfo').read_text())[1])


def rollout(root, old, new, image, new_id, old_id, verify):
    if runtime_config(root)[1] != TARGET or old == new or old != bg.active_slot():
        raise RuntimeError('Blue-green requires independent workers and an unchanged active slot')
    old_name, new_name = worker_name(old), worker_name(new)
    if command('docker', 'ps', '-aq', '--filter', 'name=^/' + new_name + '$'):
        raise RuntimeError('Standby already exists; preserve both slots for review')
    available = available_kib()
    if available < (int(WEB_LIMIT[TARGET][:-1]) + 384) * 1024:
        raise RuntimeError('Insufficient free memory for safe overlap')
    ready_runtime(old_name)
    switched_workers = False
    routed = False
    stopped = threading.Event()
    samples = []
    evidence = {}

    def watch():
        while not stopped.is_set():
            try:
                bg.probe()
                samples.append(True)
            except Exception:
                samples.append(False)
            stopped.wait(.25)

    def remove(slot):
        compose_command(root, 'stop', '-t', '45', slot)
        compose_command(root, 'rm', '-f', slot)

    def replace_workers(ref, expected):
        stop_separate_workers(root)
        write_runtime_image(root, ref, TARGET)
        compose_command(root, 'up', '-d', '--no-build', '--no-deps', *standalone(TARGET))
        verify_workers(TARGET, expected)

    def restore():
        nonlocal routed
        routed = False
        ready_runtime(old_name)
        smoke(bg.origin(old))

    with bg.ACCESS.open('rb') as log:
        log.seek(0, 2)
        monitor = threading.Thread(target=watch, daemon=True)
        monitor.start()
        try:
            compose_command(root, 'up', '-d', '--no-build', '--no-deps', new, image_override=image)
            ready(bg.origin(new))
            ready_runtime(new_name)
            smoke(bg.origin(new))
            info = inspect('container', new_name)
            if info['Image'] != new_id or info['RestartCount'] or info['State']['OOMKilled']:
                raise RuntimeError('Unexpected standby runtime')
            command('docker', 'exec', new_name, 'node', 'scripts/check-runtime-isolation.mjs', 'web')
            command('docker', 'exec', new_name, 'node', 'scripts/check-password-process.mjs')
            ready_runtime(old_name)
            keep = bg.publish_assets([old_name, new_name])
            bg.prepare_proxy(root, old)
            print('PASS standby warmup and original origin remains available', flush=True)
            switched_workers = True
            replace_workers(image, new_id)
            verify()
            ready_runtime(old_name)
            if inspect('container', old_name)['Image'] != old_id or bg.active_slot() != old:
                raise RuntimeError('Active slot changed before routing')

            def accepted():
                verify()
                for slot in (old, new):
                    html = request(bg.origin(slot), '/giris')[2].decode()
                    bundle = re.search(r'(?:src|href)="(/_astro/[^"?]+\.(?:js|css))', html)
                    if not bundle:
                        raise RuntimeError('Missing page bundle')
                    bg.probe(bundle[1])
                stopped.set()
                monitor.join()
                if os.fstat(log.fileno()).st_ino != bg.ACCESS.stat().st_ino:
                    raise RuntimeError('Access log rotated during validation')
                total, bad = bg.access_counts(log)
                evidence.update(requests=total, status502=bad, samples=len(samples), failures=samples.count(False))
                print(f'ORIGIN HANDOFF samples={len(samples)} failed={samples.count(False)} requests={total} status502={bad}', flush=True)
                if not samples or not all(samples) or not total or bad:
                    raise RuntimeError('Origin continuity check failed')

            routed = True
            bg.cutover(old, new, accepted, restore)
        except BaseException:
            # If Nginx could not confirm rollback, never stop a potentially routed web.
            if not routed:
                if switched_workers:
                    replace_workers(old_id, old_id)
                remove(new)
                print('Original web retained; candidate stopped', flush=True)
            raise
        finally:
            stopped.set()
            monitor.join()
    return keep, evidence


def scan_npm_packages(image, block=True):
    result = subprocess.run(['docker', 'run', '--rm', image, 'npm', 'audit', '--json', '--ignore-scripts'],
                            text=True, capture_output=True, check=False)
    if result.returncode not in (0, 1):
        raise RuntimeError('npm security audit failed')
    report = json.loads(result.stdout)
    if 'metadata' not in report or 'error' in report:
        raise RuntimeError('npm security audit returned no verified inventory')
    counts = report['metadata']['vulnerabilities']
    if block and (counts.get('high', 0) or counts.get('critical', 0)):
        raise RuntimeError('High/critical npm vulnerabilities prevent release')
    return {'checkedAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
            'counts': counts, 'vulnerabilities': report.get('vulnerabilities', {})}


def scan_os_packages(image, report, block=True):
    """Keep distro vulnerabilities separate from npm and reject fixable high risks."""
    command('trivy', 'image', '--scanners', 'vuln', '--pkg-types', 'os',
            '--format', 'json', '--output', str(report), image, stream=True)
    result = json.loads(report.read_text())
    vulnerabilities = [v for row in result.get('Results', []) for v in row.get('Vulnerabilities', [])]
    summary = {level: sum(v.get('Severity') == level for v in vulnerabilities)
               for level in ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'UNKNOWN')}
    print('OS vulnerability scan: ' + json.dumps(summary), flush=True)
    if block and any(v.get('Severity') in ('CRITICAL', 'HIGH') and v.get('FixedVersion') for v in vulnerabilities):
        raise RuntimeError('Fixable high/critical OS vulnerabilities prevent release')
    return summary


def audit_details(image_id, report):
    """Attach only allowlisted evidence for the exact image that Trivy scanned."""
    scan = json.loads(report.read_text())
    meta = scan.get('Metadata', {})
    if meta.get('ImageID') != image_id or not any(r.get('Class') == 'os-pkgs' for r in scan.get('Results', [])):
        raise RuntimeError('OS audit inventory missing or image changed')
    findings = [
        {key: v.get(key, '') for key in ('VulnerabilityID', 'PkgName', 'InstalledVersion',
                                          'FixedVersion', 'Severity', 'Status')}
        for row in scan['Results'] for v in row.get('Vulnerabilities', [])
        if v.get('Severity') in ('HIGH', 'CRITICAL')
    ]
    # Recheck paths inside an isolated instance with no live mounts or secrets.
    probe = '''const fs = require('node:fs');
const paths = {
  homed:['/usr/lib/systemd/systemd-homed','/lib/systemd/systemd-homed'],
  source:['/usr/bin/dpkg-source'],
  archive:require('node:child_process').execFileSync('/usr/bin/perl',
    ['-e','print join(chr(10),@INC)'],{encoding:'utf8'}).split('\\n').map(p=>p+'/Archive/Tar.pm')
};
console.log(JSON.stringify(Object.fromEntries(Object.entries(paths).map(([k,v])=>[k,v.some(p=>fs.existsSync(p))]))));'''
    components = json.loads(command('docker', 'run', '--rm', '--network=none', '--read-only',
                                    '--cap-drop=ALL', '--security-opt=no-new-privileges',
                                    image_id, 'node', '-e', probe))
    return {'osReview': {'os': meta.get('OS', {}), 'components': components, 'findings': findings}}


def release_lock(inherited_fd=None, path='/tmp/arenaturka-deployment.lock'):
    """Accept only the same real lock file, never an option that disables locking."""
    if inherited_fd is None:
        lock = open(path, 'a')
    else:
        inherited, expected = os.fstat(inherited_fd), os.stat(path)
        if (inherited.st_dev, inherited.st_ino) != (expected.st_dev, expected.st_ino):
            raise RuntimeError('Inherited release lock is not the deployment lock')
        lock = os.fdopen(os.dup(inherited_fd), 'a')
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    return lock


def deploy(root, secret, expected_commit=None, inherited_fd=None):
    lock = release_lock(inherited_fd)
    LAPS.clear()
    _LAP_CLOCK[0] = _RELEASE_START[0] = time.monotonic()
    pool = ThreadPoolExecutor(max_workers=3)
    commit = reviewed_commit(root, expected_commit)
    lap('lock-and-source-review')
    # Independent of the image build and the isolated gates: run them concurrently,
    # finish them before the timing-sensitive gates, and require the result before
    # the production switch.
    unit_tests = pool.submit(command, 'python3', '-m', 'unittest', 'discover', '-s',
                             str(root / 'deploy'), '-p', 'test_*.py', stream=True)
    command('python3', str(root / 'deploy/test-nginx-security.py'), stream=True)
    old_slot = bg.active_slot()
    next_slot = 'green' if old_slot == 'web' else 'web'
    old_name, new_name = worker_name(old_slot), worker_name(next_slot)
    initial = inspect('container', old_name)
    previous = initial['Image']
    labels = initial['Config']['Labels']
    if labels.get('com.docker.compose.project.working_dir') != str(root):
        raise RuntimeError('Unexpected Compose working directory')
    mounts = initial['Mounts']
    if not any(m['Source'] == str(root / 'data') and m['Destination'] == '/data' for m in mounts):
        raise RuntimeError('Unexpected production data mount')
    compose = (root / 'compose.yaml').read_text()
    if '    image: ${ARENA_RUNTIME_IMAGE:?Use --env-file deploy/runtime.env}' not in compose:
        raise RuntimeError('Compose must use the ignored runtime image selector')
    if inspect('image', runtime_image(root))['Id'] != previous:
        raise RuntimeError('Compose and running image disagree')
    initial_layout = runtime_config(root)[1]
    verify_workers(initial_layout, previous)
    for role in set(WORKERS) - set(standalone(initial_layout)):
        if command('docker', 'ps', '-aq', '--filter', 'name=^/' + worker_name(role) + '$'):
            raise RuntimeError('Unexpected existing container for ' + role)
    expected = fingerprint(root)
    validate_dockerfiles(root)
    attestation_problem = verify_attestation(root, commit, expected)
    attested = attestation_problem is None
    print('RELEASE GATES: ' + ('verified attestation; image build skips the duplicate gate run'
                               if attested else 'running in image build (' + attestation_problem + ')'),
          flush=True)
    private_hashes = {str(p): hashlib.sha256(p.read_bytes()).hexdigest()
                      for p in root.glob('.*.env')}
    data_inode = (root / 'data/arena.sqlite').stat().st_ino
    release = time.strftime('%Y%m%dT%H%M%SZ', time.gmtime()) + '-' + secrets.token_hex(3)
    image = REPOSITORY + ':release-' + release
    if not secret.is_file() or secret.stat().st_mode & 0o077:
        raise RuntimeError('Build secret must exist and be readable only by its owner')
    if not secret.read_bytes().strip():
        raise RuntimeError('Empty Nucleo build secret')
    lap('preflight-checks')
    smoke(bg.origin(old_slot))
    smoke('https://arenaturka.com')
    lap('smoke-before-build')
    with tempfile.TemporaryDirectory(prefix='arenaturka-release-', dir='/opt') as temporary:
        stage = Path(temporary)
        for name in INPUTS:
            source = root / name
            if source.is_dir():
                shutil.copytree(source, stage / name, ignore=shutil.ignore_patterns('__pycache__'))
            elif source.exists():
                shutil.copy2(source, stage / name)
        if fingerprint(stage) != expected or fingerprint(root) != expected:
            raise RuntimeError('Source changed during snapshot; retry with reviewed source')
        lap('source-snapshot')
        command('docker', 'build', '--pull', '--progress=plain', '--label', OWNER,
                '--label', 'ai.arenaturka.release=' + release,
                '--label', 'org.opencontainers.image.revision=' + commit,
                '--secret', 'id=nucleo_license_key,src=' + str(secret),
                '--build-arg', 'RUN_RELEASE_GATES=' + ('0' if attested else '1'),
                '--build-arg', 'SITE_ENV=production', '--build-arg',
                'PUBLIC_SITE_URL=https://arenaturka.com', '-t', image, str(stage), stream=True)
        lap('docker-build')
        candidate = inspect('image', image)
        if len(candidate['RootFS']['Layers']) > 32:
            raise RuntimeError('Candidate has unexpected layer depth')
        runtime = json.loads(command('docker', 'run', '--rm', image, 'node', '-e',
                                     'console.log(JSON.stringify({node:process.version,sqlite:process.versions.sqlite}))'))
        if runtime['node'] != 'v26.15.1':
            raise RuntimeError('Candidate must run patched Node.js v26.15.1')
        lap('candidate-runtime-check')
        # Read-only image scans share no state with the isolated database
        # checks; start them together and require both results before the switch.
        npm_future = pool.submit(scan_npm_packages, image)
        os_future = pool.submit(scan_os_packages, image, stage / 'os-security-scan.json')
        migration_summary = isolated_verify(image, previous, root, wait_for_unit_tests=unit_tests.result)
        npm_scan = npm_future.result()
        os_scan = os_future.result()
        npm_scan.update(audit_details(candidate['Id'], stage / 'os-security-scan.json'))
        lap('security-scans (waited after isolated verification)')
        if (reviewed_commit(root) != commit or fingerprint(root) != expected
                or (root / 'compose.yaml').read_text() != compose
                or inspect('container', old_name)['Id'] != initial['Id']):
            raise RuntimeError('Concurrent source/deployment change; production not replaced')

        def verify():
            ready(bg.origin(next_slot))
            smoke(bg.origin(next_slot))
            smoke('https://arenaturka.com')
            ready_runtime(new_name)
            layout = runtime_config(root)[1]
            verify_workers(layout, candidate['Id'])
            for role in ['web', *standalone(layout)]:
                name = new_name if role == 'web' else worker_name(role)
                info = inspect('container', name)
                limit = WEB_LIMIT[layout] if role == 'web' else WORKERS[role][0]
                if (info['RestartCount'] or info['State']['OOMKilled'] or
                        info['HostConfig']['Memory'] != int(limit[:-1]) * 1024**2):
                    raise RuntimeError('Unstable service or unexpected memory limit: ' + role)
                command('docker', 'exec', name, 'node', 'scripts/check-runtime-isolation.mjs', role)
            command('docker', 'exec', new_name, 'node', 'scripts/migrate.mjs', '--check', stream=True)
            if (root / 'data/arena.sqlite').stat().st_ino != data_inode:
                raise RuntimeError('Production database file was replaced')
            for name, digest in private_hashes.items():
                if hashlib.sha256(Path(name).read_bytes()).hexdigest() != digest:
                    raise RuntimeError('Private environment file changed')
            with closing(sqlite3.connect('file:' + str(root / 'data/arena.sqlite') + '?mode=ro', uri=True)) as db, db:
                if db.execute('PRAGMA quick_check').fetchone()[0] != 'ok':
                    raise RuntimeError('Production SQLite check failed')

        lap('concurrency-recheck')
        assets, continuity = rollout(root, old_slot, next_slot, image, candidate['Id'], previous, verify)
        lap('switch-and-production-verification')
        # State contains image IDs and source hashes only, never DB or secrets.
        state = {'web_slot': next_slot, 'previous_slot': old_slot, 'origin_checks': continuity, 'current': candidate['Id'], 'current_tag': image, 'previous': previous,
                 'previous_tag': initial['Config']['Image'], 'source_commit': commit,
                 'release_gates': 'attested-before-build' if attested else 'in-image-build',
                 'layout': TARGET, 'previous_layout': initial_layout, 'stages': stages(initial_layout, TARGET),
                 'gates': ['blue-green-continuity', 'worker-isolation-and-restart', 'seo-isolation-and-restart', 'patched-node-runtime', 'os-security-scan', 'npm-security-scan', 'admin-elevation-and-expiry', 'member-role-boundaries', 'post-likes-persistence-and-login', 'hardened-candidate-runtime', 'full-test-suite', 'typecheck', 'production-build', 'release-unit-tests', 'isolated-runtime', 'background-worker', 'schema-upgrade', 'previous-image-compatibility', 'content-conflicts-and-history', 'newsroom-draft-endpoint', 'comment-moderation-and-restoration', 'media-conflicts-history-and-undo', 'mail-atomic-capacity-and-recovery', 'contact-form-security-and-delivery', 'partnership-workflow-and-publication', 'iyzico-callback-proxy', 'content-opportunities-auth-and-conflicts', 'member-identity-conflicts-and-audit', 'password-capacity-load-and-recovery', 'database-contention-and-recovery', 'media-albums-and-previous-image', 'cache-invalidation-public-and-admin'],
                 'schema_migrations': migration_summary, 'runtime_versions': runtime, 'os_security': os_scan,
                 'source_hashes': expected}
        audit_path = root / 'data/security-audit.json'
        atomic_write(audit_path, json.dumps(npm_scan | {'os': os_scan}) + '\n')
        os.chown(audit_path, 1000, 1000)
        atomic_write(root / 'deploy/os-security-scan.json', (stage / 'os-security-scan.json').read_text())
        atomic_write(root / 'deploy/release-state.json', json.dumps(state, indent=2) + '\n')
        if bg.active_slot() != next_slot or inspect('container', old_name)['Id'] != initial['Id']:
            raise RuntimeError('Refusing to retire a changed web slot')
        compose_command(root, 'stop', '-t', '45', old_slot)
        compose_command(root, 'rm', '-f', old_slot)
        bg.prune_assets(assets)
        cleanup(candidate['Id'], previous, new_name)
        lap('state-write-and-cleanup')
        pool.shutdown()
        print('TIMING_SUMMARY ' + json.dumps({'total_seconds': round(time.monotonic() - _RELEASE_START[0], 1),
                                              'stages': LAPS}), flush=True)
        print(json.dumps({'status': 'verified', 'image': image,
                          'layers': len(candidate['RootFS']['Layers']), 'previous': previous,
                          'source_commit': commit}), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=ROOT)
    parser.add_argument('--secret-file', type=Path,
                        default=Path('/root/.config/arenaturka/nucleo-license-key'))
    parser.add_argument('--expected-commit', help='Refuse to release a different commit')
    parser.add_argument('--lock-fd', type=int, help='Already-held deployment lock from the trusted host gateway')
    args = parser.parse_args()
    deploy(args.root.resolve(), args.secret_file, args.expected_commit, args.lock_fd)
