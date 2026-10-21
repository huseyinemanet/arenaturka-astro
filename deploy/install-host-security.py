#!/usr/bin/env python3
"""Install reviewed host controls; validate and restore prior config on failure."""
import argparse
import os
from pathlib import Path
import subprocess

ROOT=Path(__file__).resolve().parent

def run(*args):
    return subprocess.run(args,check=True,text=True,capture_output=True).stdout

def install(changes,validate,reload):
    originals={path:path.read_bytes() if path.exists() else None for path in changes}
    try:
        for path,text in changes.items():
            path.write_text(text);path.chmod(0o644)
        run(*validate);run(*reload)
    except BaseException:
        for path,data in originals.items():
            if data is None:path.unlink(missing_ok=True)
            else:path.write_bytes(data)
        run(*validate)
        raise

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--hsts-max-age',choices=['86400','31536000'],default='86400')
    parser.add_argument('--ssh',action='store_true',help='Only after independent key/sudo/Git/backup checks')
    args=parser.parse_args()
    if os.geteuid()!=0:raise RuntimeError('Host configuration requires sudo')
    extra=Path('/etc/nginx/snippets/arenaturka-extra.conf')
    text=extra.read_text().split('# BEGIN ARENA SECURITY')[0].rstrip()+'\n'
    text+='''\n# BEGIN ARENA SECURITY
limit_req zone=arena_auth burst=10 nodelay;
limit_req_status 429;
proxy_hide_header X-Content-Type-Options;
add_header Strict-Transport-Security "max-age='''+args.hsts_max_age+'''" always;
# END ARENA SECURITY
'''
    install({Path('/etc/nginx/conf.d/arenaturka-auth-limits.conf'):(ROOT/'auth-limits-nginx.conf').read_text(),extra:text},
            ['nginx','-t'],['systemctl','reload','nginx'])
    if args.ssh:
        user=Path('/home/arenadeploy/.ssh/authorized_keys')
        if not user.is_file() or not user.read_text().strip():raise RuntimeError('Verified deployment key is required')
        install({Path('/etc/ssh/sshd_config.d/00-arena-key-only.conf'):'''# Verified arenadeploy key/sudo is the management entrypoint.
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
AuthenticationMethods publickey
PubkeyAuthentication yes
MaxAuthTries 3
'''},['sshd','-t'],['systemctl','reload','ssh'])
    print('Host controls installed and validated')

if __name__=='__main__':main()
