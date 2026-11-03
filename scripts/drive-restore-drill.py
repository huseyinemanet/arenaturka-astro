#!/usr/bin/env python3
"""Monthly independent Mac recovery drill; launchd catches up when awake."""
import argparse
import fcntl
import importlib.util
import json
import os
import plistlib
import sys
from pathlib import Path
import shutil
import signal
import socket
import subprocess
import tempfile
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
CONFIG = Path.home() / '.config/arenaturka-drive-backup'
spec = importlib.util.spec_from_file_location('drive_backup', ROOT / 'deploy/drive-backup.py')
b = importlib.util.module_from_spec(spec)
spec.loader.exec_module(b)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def app_smoke(recovery, temp):
    # Verify first, then remove secrets from the disposable build. Only the web
    # process runs. macOS sandbox denies external network even if a future import
    # starts background activity. Never start the production supervisor/workers.
    app = recovery / 'app'
    for p in list(app.rglob('*')):
        if p.is_file() and (p.name.endswith('.env') or p.name.startswith('.env')):
            p.unlink()
    key = recovery / 'host/root/.config/arenaturka/nucleo-license-key'
    env = {'PATH': os.environ['PATH'], 'HOME': str(temp / 'home'), 'TMPDIR': str(temp),
           'ASTRO_TELEMETRY_DISABLED': '1', 'DATA_DIR': str(app / 'data'),
           'SITE_ENV': 'production', 'PUBLIC_SITE_URL': 'https://arenaturka.com',
           'SERVER_BACKUPS': 'off', 'NODE_ENV': 'production'}
    Path(env['HOME']).mkdir()
    node = shutil.which('node')
    if not node or not shutil.which('sandbox-exec'):
        raise b.BackupError('mac_runtime_missing')
    # Reuse installed packages only when the exact restored dependency lock agrees.
    if (ROOT/'node_modules').exists() and b.sha(ROOT/'package-lock.json') == b.sha(app/'package-lock.json'):
        (app/'node_modules').symlink_to(ROOT/'node_modules', target_is_directory=True)
    else:
        buildenv={**env,'NODE_ENV':'development','NUCLEO_LICENSE_KEY':key.read_text().strip()}
        b.run(['npm','ci','--no-audit','--no-fund'],cwd=app,env=buildenv,timeout=1200)
    policy='(version 1)(allow default)(deny network*)(allow network-inbound (local ip "localhost:*"))(allow network-outbound (remote ip "localhost:*"))'
    probe="const net=require('node:net');const s=net.connect({host:'1.1.1.1',port:443});s.on('connect',()=>process.exit(2));s.on('error',e=>process.exit(['EPERM','EACCES'].includes(e.code)?0:3));setTimeout(()=>process.exit(4),3000);"
    b.run(['/usr/bin/sandbox-exec','-p',policy,node,'-e',probe],env=env,timeout=10)
    b.run(['/usr/bin/sandbox-exec','-p',policy,node,'node_modules/astro/bin/astro.mjs','build'],cwd=app,env=env,timeout=600)
    with socket.socket() as s:
        s.bind(('127.0.0.1',0)); port=s.getsockname()[1]
    env.update(HOST='127.0.0.1',PORT=str(port))
    policy='(version 1)(allow default)(deny network*)(allow network-inbound (local ip "localhost:*"))(allow network-outbound (remote ip "localhost:*"))'
    with (temp/'runtime.log').open('wb') as log:
        proc=subprocess.Popen(['/usr/bin/sandbox-exec','-p',policy,node,'dist/server/entry.mjs'],cwd=app,env=env,stdout=log,stderr=log,start_new_session=True)
        try:
            for _ in range(60):
                if proc.poll() is not None:raise b.BackupError('restored_app_exited')
                try:
                    with urllib.request.build_opener(NoRedirect()).open(urllib.request.Request(f'http://127.0.0.1:{port}/', headers={'Host':'arenaturka.com'}),timeout=2) as response:
                        body=response.read()
                        if response.status==200 and b'Arena' in body:break
                except (OSError,TimeoutError):pass
                time.sleep(1)
            else:raise b.BackupError('restored_app_http_failed')
        finally:
            if proc.poll() is None:
                os.killpg(proc.pid,signal.SIGTERM)
                try:proc.wait(timeout=10)
                except subprocess.TimeoutExpired:os.killpg(proc.pid,signal.SIGKILL);proc.wait()


def main():
    parser=argparse.ArgumentParser();parser.add_argument('--force',action='store_true');parser.add_argument('--install',action='store_true');args=parser.parse_args()
    os.umask(0o077);CONFIG.mkdir(mode=0o700,exist_ok=True)
    if args.install:
        label='com.arenaturka.drive-restore-drill'
        target=Path.home()/'Library/LaunchAgents'/f'{label}.plist'
        target.parent.mkdir(parents=True,exist_ok=True)
        job={'Label':label,'ProgramArguments':[sys.executable,str(Path(__file__).resolve())],
             'RunAtLoad':True,'StartInterval':3600,'ProcessType':'Background',
             'EnvironmentVariables':{'PATH':'/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin'},
             'StandardOutPath':str(CONFIG/'drill.log'),'StandardErrorPath':str(CONFIG/'drill.log')}
        target.write_bytes(plistlib.dumps(job));target.chmod(0o600)
        subprocess.run(['launchctl','bootout',f'gui/{os.getuid()}/{label}'],stdout=subprocess.PIPE,stderr=subprocess.PIPE)
        b.run(['launchctl','bootstrap',f'gui/{os.getuid()}',target])
        print('Monthly restore drill installed; hourly catch-up while Mac is awake.')
        return
    with (CONFIG/'drill.lock').open('a') as lock:
        try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:return
        month=b.now().astimezone(b.ZONE).strftime('%Y-%m')
        if not args.force and b.read_json(CONFIG/'last-drill.json').get('month')==month:return
        try:
            # Keychain, not the server password file, is the independent recovery route.
            password=b.run(['/usr/bin/security','find-generic-password','-a','hsynemanet@gmail.com','-s','arenaturka-drive-restic','-w']).decode().strip()
            repo=b.Repository(CONFIG)
            with tempfile.TemporaryDirectory(prefix='arenaturka-drive-drill-') as d:
                temp=Path(d); private=temp/'config';private.mkdir()
                for name in ('repository.json','rclone.conf'):shutil.copy2(CONFIG/name,private/name)
                (private/'password').write_text(password+'\n');(private/'password').chmod(0o600)
                repo=b.Repository(private);repo.check_identity()
                verified=repo.verified()
                if not verified:raise b.BackupError('no_verified_snapshot')
                snapshot=max(verified,key=lambda s:s['time'])
                repo.call('restore',snapshot['id'],'--target',temp/'restore')
                recovery=temp/'restore/recovery';result=b.verify(recovery)
                # Source/private configuration and a portable source bundle are mandatory.
                for name in ('source.bundle','app/.member-mail.env','app/.google-oauth.env','host/etc/passwd'):
                    if not (recovery/name).is_file():raise b.BackupError('recovery_material_missing')
                app_smoke(recovery,temp)
                result.update(month=month,snapshot=snapshot['id'],verified_at=b.now().isoformat(),app_http='passed',external_network='denied',workers='not_started')
            b.run(['ssh','-o','BatchMode=yes','-o','ConnectTimeout=15','arenaturka','sudo -n /usr/local/sbin/arenaturka-drive-backup drill-report'], input=json.dumps({'ok':True,'snapshot':snapshot['id']}).encode(), timeout=60)
            b.atomic_json(CONFIG/'last-drill.json',result)
            print(json.dumps({'ok':True,'month':month,'snapshot':snapshot['id']}))
        except Exception as error:
            b.atomic_json(CONFIG/'drill-failure.json',{'at':b.now().isoformat(),'code':str(error) if isinstance(error,b.BackupError) else type(error).__name__})
            try:
                b.run(['ssh','-o','BatchMode=yes','-o','ConnectTimeout=15','arenaturka','sudo -n /usr/local/sbin/arenaturka-drive-backup drill-report'], input=b'{"ok":false}', timeout=60)
            except Exception:pass
            print(json.dumps({'ok':False,'code':str(error) if isinstance(error,b.BackupError) else type(error).__name__}),flush=True)
            raise SystemExit(1) from None


if __name__=='__main__':main()
