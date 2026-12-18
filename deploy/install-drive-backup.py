#!/usr/bin/env python3
"""Install reviewed host units; activation requires a first verified backup."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess

APP = Path('/opt/arenaturka-astro')
STATE = Path('/var/lib/arenaturka-drive-backup')
BASE = 'arenaturka-drive-backup'
MOUNT = 'run-arenaturka_drive_backup.mount'


def run(*args):
    return subprocess.check_output(args, text=True).strip()


def units():
    common = '''[Service]
Type=oneshot
User=root
UMask=0077
Nice=10
IOSchedulingClass=idle
NoNewPrivileges=true
PrivateTmp=false
PrivateMounts=true
ProtectSystem=strict
ProtectHome=read-only
ReadWritePaths=/run/arenaturka_drive_backup /var/lib/arenaturka-drive-backup /root/.config/arenaturka-drive-backup /tmp
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6
MemoryMax=2560M
TimeoutStartSec=3h
TimeoutStopSec=30
KillMode=control-group
'''
    result = {MOUNT: """[Unit]
Description=ArenaTurka private RAM-only backup staging

[Mount]
What=tmpfs
Where=/run/arenaturka_drive_backup
Type=tmpfs
Options=size=2304M,mode=0700,nosuid,nodev,noexec

[Install]
WantedBy=multi-user.target
"""}
    for action, calendar in [('backup', '*-*-* 03:00:00 Europe/Istanbul'),
                             ('check', 'Sun *-*-* 06:00:00 Europe/Istanbul'),
                             ('watch', 'hourly')]:
        name = BASE if action == 'backup' else BASE + '-' + action
        unit = '[Unit]\nDescription=ArenaTurka encrypted Drive ' + action + '\nWants=network-online.target\nAfter=network-online.target\n'
        unit += 'Requires=' + MOUNT + '\nAfter=' + MOUNT + '\n'
        if action == 'backup':
            unit += 'StartLimitIntervalSec=12h\nStartLimitBurst=3\nOnFailure=' + BASE + '-watch.service\n'
        unit += '\n' + common + 'ExecStart=/usr/bin/python3 /usr/local/sbin/arenaturka-drive-backup ' + action + '\n'
        if action == 'backup':
            unit += 'Restart=on-failure\nRestartSec=15min\n'
        result[name + '.service'] = unit
        result[name + '.timer'] = ('[Unit]\nDescription=ArenaTurka Drive ' + action + ' schedule\n\n'
                                   '[Timer]\nOnCalendar=' + calendar + '\nPersistent=true\nAccuracySec=1min\n'
                                   '\n[Install]\nWantedBy=timers.target\n')
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--activate', action='store_true')
    args = parser.parse_args()
    if os.geteuid() != 0:
        raise SystemExit('Run as root')
    if run('git', '-C', str(APP), 'status', '--porcelain'):
        raise SystemExit('Production checkout must be clean')
    if run('git', '-C', str(APP), 'branch', '--show-current') != 'main':
        raise SystemExit('Production branch must be main')
    if run('git', '-C', str(APP), 'rev-parse', 'HEAD') != run('git', '-C', str(APP), 'rev-parse', 'origin/main'):
        raise SystemExit('Production source must equal origin/main')
    for action in ('', '-check', '-watch'):
        state = run('systemctl', 'show', BASE + action + '.service', '--property=ActiveState', '--value')
        if state in ('active', 'activating', 'deactivating'):
            raise SystemExit('Wait for active Drive services before installing')
    STATE.mkdir(mode=0o700, exist_ok=True)
    if not (STATE/'enrolled.json').exists():
        from datetime import datetime, timezone
        (STATE/'enrolled.json').write_text(json.dumps({'at':datetime.now(timezone.utc).isoformat()}))
        (STATE/'enrolled.json').chmod(0o600)
    target = Path('/usr/local/sbin/arenaturka-drive-backup')
    shutil.copyfile(APP / 'deploy/drive-backup.py', target)
    target.chmod(0o700)
    # Existing minute collector now exports allowlisted Drive evidence only.
    collector = Path('/usr/local/sbin/arenaturka-astro-status')
    shutil.copyfile(APP / 'deploy/astro-status.py', collector)
    collector.chmod(0o700)
    for name, contents in units().items():
        p = Path('/etc/systemd/system') / name
        p.write_text(contents)
        p.chmod(0o644)
    run('systemd-analyze', 'verify', *[str(Path('/etc/systemd/system') / n) for n in units()])
    run('systemctl', 'daemon-reload')
    run('systemctl', 'enable', '--now', MOUNT)
    if args.activate:
        success = json.loads((STATE / 'last-success.json').read_text())
        if not success.get('verified_at') or not success.get('snapshot'):
            raise SystemExit('A verified first backup is required before activation')
        for name in units():
            if name.endswith('.timer'):
                run('systemctl', 'enable', '--now', name)
    print('Installed' + (' and activated' if args.activate else '; timers not activated'))


if __name__ == '__main__':
    main()
