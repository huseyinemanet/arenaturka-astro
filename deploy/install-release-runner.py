#!/usr/bin/env python3
"""Install the host release runner behind the admin publish button (run as root once)."""
import argparse
import os
import shutil
import subprocess
from pathlib import Path

APP = Path('/opt/arenaturka-astro')
TARGET = Path('/usr/local/sbin/arenaturka-release-runner')
BASE = 'arenaturka-release'
REQUEST = APP / 'data/release-request.json'


def run(*args):
    return subprocess.run(args, check=True, text=True, stdout=subprocess.PIPE).stdout.strip()


def units():
    exec_line = 'ExecStart=/usr/bin/python3 %s ' % TARGET
    service = ('[Unit]\nDescription=ArenaTurka admin-requested release\n'
               'After=docker.service network-online.target\nWants=network-online.target\n'
               'StartLimitIntervalSec=1h\nStartLimitBurst=6\n\n'
               # PrivateTmp stays off: release.py's deployment lock lives in /tmp.
               '[Service]\nType=oneshot\nNoNewPrivileges=true\nPrivateTmp=false\n'
               'TimeoutStartSec=3h\nTimeoutStopSec=60\nKillMode=control-group\n'
               'Nice=10\n' + exec_line + 'apply\n')
    watcher = ('[Unit]\nDescription=ArenaTurka release request watcher\n\n'
               '[Path]\nPathExists=%s\nUnit=%s-apply.service\n\n'
               '[Install]\nWantedBy=multi-user.target\n' % (REQUEST, BASE))
    check = ('[Unit]\nDescription=ArenaTurka pending release check\nAfter=network-online.target\n\n'
             '[Service]\nType=oneshot\nNoNewPrivileges=true\nPrivateTmp=false\nTimeoutStartSec=5min\n'
             'Nice=10\n' + exec_line + 'check\n')
    timer = ('[Unit]\nDescription=ArenaTurka pending release check schedule\n\n'
             '[Timer]\nOnBootSec=2min\nOnUnitActiveSec=10min\nAccuracySec=1min\n\n'
             '[Install]\nWantedBy=timers.target\n')
    return {BASE + '-apply.service': service, BASE + '-apply.path': watcher,
            BASE + '-check.service': check, BASE + '-check.timer': timer}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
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
    shutil.copyfile(APP / 'deploy/release-runner.py', TARGET)
    TARGET.chmod(0o700)
    for name, contents in units().items():
        path = Path('/etc/systemd/system') / name
        path.write_text(contents)
        path.chmod(0o644)
    run('systemd-analyze', 'verify', *[str(Path('/etc/systemd/system') / n) for n in units()])
    run('systemctl', 'daemon-reload')
    if args.activate:
        run('systemctl', 'enable', '--now', BASE + '-apply.path', BASE + '-check.timer')
    print('Installed' + (' and activated' if args.activate else '; units not activated'))


if __name__ == '__main__':
    main()
