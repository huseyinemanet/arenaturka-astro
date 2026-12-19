#!/usr/bin/env python3
"""Install reviewed host controls; validate and restore prior config on failure."""
import argparse
import os
import blue_green
import re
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
    parser.add_argument('--hsts-max-age',choices=['86400','31536000'],default=None)
    csp=parser.add_mutually_exclusive_group()
    csp.add_argument('--enforce-csp',action='store_true',help='Only after report-only browser/provider checks')
    csp.add_argument('--report-only',action='store_true',help='Explicitly return CSP to observation mode')
    parser.add_argument('--ssh',action='store_true',help='Only after independent key/sudo/Git/backup checks')
    args=parser.parse_args()
    if os.geteuid()!=0:raise RuntimeError('Host configuration requires sudo')
    extra=Path('/etc/nginx/snippets/arenaturka-extra.conf')
    previous=extra.read_text()
    existing_hsts=re.search(r'Strict-Transport-Security "max-age=(\d+)"',previous)
    hsts=args.hsts_max_age or (existing_hsts.group(1) if existing_hsts else '86400')
    enforce=args.enforce_csp or ('add_header Content-Security-Policy ' in previous and not args.report_only)
    text=previous.split('# BEGIN ARENA SECURITY')[0].rstrip()+'\n'
    text+='''\n# BEGIN ARENA SECURITY
limit_req zone=arena_auth burst=10 nodelay;
limit_req_status 429;
proxy_hide_header X-Content-Type-Options;
add_header Strict-Transport-Security "max-age='''+hsts+'''" always;
# END ARENA SECURITY
'''
    text+=(ROOT/'iyzico-callback-nginx.conf').read_text()
    if enforce:
        policy=run('docker','exec',f'arenaturka-astro-{blue_green.active_slot()}-1','node','--input-type=module','-e',
                   "import {CSP_POLICY} from './src/lib/security-headers.mjs';console.log(CSP_POLICY)").strip()
        if not policy.startswith("default-src 'self'") or any(c in policy for c in ['\n','\r','"','$']):
            raise RuntimeError('Invalid running-image CSP policy')
        text+='proxy_hide_header Content-Security-Policy-Report-Only;\nadd_header Content-Security-Policy "'+policy+'" always;\n'
    install({Path('/etc/nginx/conf.d/arenaturka-member-privacy.conf'):(ROOT/'member-privacy-nginx.conf').read_text(),Path('/etc/nginx/conf.d/arenaturka-auth-limits.conf'):(ROOT/'auth-limits-nginx.conf').read_text(),extra:text,Path('/etc/nginx/snippets/cloudflare-realip.conf'):(ROOT/'cloudflare-realip.conf').read_text()},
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
