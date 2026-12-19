"""Nginx handoff for two loopback web slots. Called under the release lock."""
from pathlib import Path
import os
import re
import subprocess
import tempfile
import time

PORTS = {'web': 14321, 'green': 14322}
ACTIVE = Path('/etc/nginx/conf.d/arenaturka-active.conf')
SITE = Path('/etc/nginx/sites-available/arenaturka.com')
EXTRA = Path('/etc/nginx/snippets/arenaturka-extra.conf')
ASSETS = Path('/var/lib/arenaturka-assets/_astro')
ACCESS = Path('/var/log/nginx/access.log')
ASSET = re.compile(r'[A-Za-z0-9_.-]+\.(?:css|js)')


def origin(slot):
    return 'http://127.0.0.1:' + str(PORTS[slot])


def upstream(slot):
    return ('upstream arena_active { server 127.0.0.1:%d; }\n' % PORTS[slot] +
            'map $remote_addr $arena_probe_origin { default ""; 127.0.0.1 $upstream_addr; }\n')


def active_slot():
    if not ACTIVE.exists():
        return 'web'
    content = ACTIVE.read_text()
    for slot in PORTS:
        if content == upstream(slot):
            return slot
    raise RuntimeError('Unrecognized Nginx upstream; refusing to guess active slot')


def put(path, text):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        tmp = Path(f.name)
        f.write(text.encode())
    try:
        tmp.chmod(0o644)
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def workers():
    master = int(Path('/run/nginx.pid').read_text())
    lines = subprocess.check_output(['ps','-o','pid=,args=','--ppid',str(master)], text=True)
    return {int(line.split()[0]) for line in lines.splitlines() if 'nginx: worker process' in line}


def probe(path='/robots.txt'):
    # TLS, virtual host, proxy and app. Only a loopback request sees this header.
    output = subprocess.check_output(['curl','--silent','--show-error','--noproxy','*',
        '--resolve','arenaturka.com:443:127.0.0.1','--max-time','6','-D','-','-o','/dev/null',
        'https://arenaturka.com' + path], text=True)
    if not re.match(r'HTTP/\S+ 200\b', output):
        raise RuntimeError('Origin probe did not return 200')
    match = re.search(r'^X-Arena-Origin: (127\.0\.0\.1:\d+)\s*$', output, re.I|re.M)
    return match[1] if match else ''


def drain(slot, previous):
    deadline = time.monotonic() + 150
    while time.monotonic() < deadline:
        current = workers()
        if current and not previous.intersection(current) and probe() == '127.0.0.1:' + str(PORTS[slot]):
            return
        time.sleep(.2)
    raise RuntimeError('Nginx did not drain and confirm the selected upstream')


def reload_files(changes, slot):
    originals = {p: p.read_text() if p.exists() else None for p in changes}
    previous = workers()
    if not previous:
        raise RuntimeError('Missing Nginx workers')
    try:
        for path, value in changes.items():
            put(path, value)
        subprocess.run(['nginx','-t'], check=True)
        subprocess.run(['systemctl','reload','nginx'], check=True)
        drain(slot, previous)
    except BaseException:
        for path, value in originals.items():
            if value is None:
                path.unlink(missing_ok=True)
            else:
                put(path, value)
        # Leave both web slots available until rollback has verified its own reload.
        raise


def prepare_proxy(root, slot):
    site = (root / 'nginx.conf').read_text()
    callback = (root / 'deploy/iyzico-callback-nginx.conf').read_text()
    extra = EXTRA.read_text()
    if ACTIVE.exists():
        if SITE.read_text() != site or extra.count(callback) != 1 or active_slot() != slot:
            raise RuntimeError('Nginx routing differs from reviewed configuration')
        if probe() != '127.0.0.1:' + str(PORTS[slot]):
            raise RuntimeError('Nginx running upstream differs from disk')
        return
    # Adopt only the exact previous site; preserve all private host-specific controls.
    legacy_site = site[:site.index('    add_header X-Arena-Origin')] + site[site.index('    location / {\n        proxy_pass http://arena_active;'):]
    legacy_site = legacy_site.replace('http://arena_active', origin('web'))
    legacy_callback = callback.replace('http://arena_active', origin('web'))
    if slot != 'web' or SITE.read_text() != legacy_site or extra.count(legacy_callback) != 1:
        raise RuntimeError('Unexpected legacy Nginx site or payment location')
    reload_files({ACTIVE: upstream(slot), SITE: site, EXTRA: extra.replace(legacy_callback, callback)}, slot)


def publish_assets(containers):
    # Only public, content-addressed Astro bundles. Never copy application source or user data.
    ASSETS.mkdir(mode=0o755, parents=True, exist_ok=True)
    ASSETS.parent.chmod(0o755)
    ASSETS.chmod(0o755)
    keep = set()
    with tempfile.TemporaryDirectory(dir=ASSETS.parent) as tmp:
        for container in containers:
            directory = Path(tmp) / container
            subprocess.run(['docker','cp',container + ':/app/dist/client/_astro',str(directory)], check=True)
            for file in directory.iterdir():
                if not ASSET.fullmatch(file.name) or file.is_symlink() or not file.is_file():
                    raise RuntimeError('Unexpected public bundle')
                target = ASSETS / file.name
                if target.exists():
                    if target.is_symlink() or file.read_bytes() != target.read_bytes():
                        raise RuntimeError('Different bundle contents for the same asset URL')
                else:
                    file.chmod(0o644)
                    os.replace(file, target)
                keep.add(file.name)
    if not keep:
        raise RuntimeError('No public bundles')
    return keep


def prune_assets(keep):
    for path in ASSETS.iterdir():
        if ASSET.fullmatch(path.name) and path.name not in keep and path.is_file() and not path.is_symlink():
            path.unlink()


def access_counts(lines):
    codes = []
    for line in lines:
        match = re.search(rb'\] "[^"]*" (\d{3}) ', line)
        if match:
            codes.append(int(match[1]))
    return len(codes), codes.count(502)


def cutover(old, new, verify, restore):
    # On a failed reload the running configuration can differ from disk.
    # Always reload the old target, then wait for candidate connections to finish.
    try:
        reload_files({ACTIVE: upstream(new)}, new)
        verify()
    except BaseException:
        reload_files({ACTIVE: upstream(old)}, old)
        restore()
        raise
