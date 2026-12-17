#!/usr/bin/env python3
"""Temporary origin admission during a catalog CPU incident; never restart Nginx."""
import argparse
import os
from pathlib import Path
import subprocess

BEGIN = '# BEGIN ARENA TEMPORARY CATALOG GUARD'
END = '# END ARENA TEMPORARY CATALOG GUARD'
ZONE = '''# Temporary catalog incident guard. Empty keys are not counted.
map $uri $arena_catalog_path {
    default "";
    ~^/(?:oyun/|oyun-cikis-takvimi(?:/|$)) catalog;
}
map $http_cookie $arena_catalog_guard {
    default $arena_catalog_path;
    ~*arena_(?:member|admin)= "";
}
limit_conn_zone $arena_catalog_guard zone=arena_catalog_guard:1m;
'''

def snippet(text, enabled):
    if BEGIN in text:
        before, rest = text.split(BEGIN, 1)
        if END not in rest:
            raise RuntimeError('Incomplete guard marker; preserve existing configuration')
        text = before + rest.split(END, 1)[1].lstrip('\n')
    if enabled:
        text = text.rstrip() + '\n' + BEGIN + '\nlimit_conn arena_catalog_guard 1;\nlimit_conn_status 429;\n' + END + '\n'
    return text

def install(enabled, directory=Path('/etc/nginx')):
    extra = directory / 'snippets/arenaturka-extra.conf'
    zone = directory / 'conf.d/arenaturka-catalog-guard.conf'
    originals = {p: p.read_bytes() if p.exists() else None for p in [extra, zone]}
    def put(path, value):
        if value is None:
            path.unlink(missing_ok=True)
        else:
            path.write_bytes(value)
            path.chmod(0o644)
    try:
        put(extra, snippet(originals[extra].decode(), enabled).encode())
        put(zone, ZONE.encode() if enabled else None)
        subprocess.run(['nginx', '-t'], check=True)
        subprocess.run(['systemctl', 'reload', 'nginx'], check=True)
    except BaseException:
        for path, value in originals.items():
            put(path, value)
        subprocess.run(['nginx', '-t'], check=True)
        raise

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--enable', action='store_true')
    group.add_argument('--disable', action='store_true')
    args = parser.parse_args()
    if os.geteuid() != 0:
        raise RuntimeError('Host configuration requires sudo')
    install(args.enable)
    print('Temporary catalog guard ' + ('enabled' if args.enable else 'removed'))
