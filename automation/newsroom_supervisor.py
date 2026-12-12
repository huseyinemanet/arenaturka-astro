"""One launchd worker, with a process lock held across every catch-up attempt."""
import fcntl
import json
import os
from pathlib import Path
import subprocess
import sys
import time
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from newsroom import Newsroom
from newsroom_runtime import diagnostics

def main():
    room = Newsroom()
    room.root.mkdir(exist_ok=True, mode=0o700)
    with (room.root/'runner.lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return
        awake = subprocess.Popen(['/usr/bin/caffeinate', '-i', '-s', '-w', str(os.getpid())])
        try:
            while True:
                date = datetime.now(ZoneInfo('Europe/Istanbul'))
                # Daily reports include evidence-based counts and never contact the CMS.
                report_date = date if date.hour >= 19 else date-timedelta(days=1)
                reports = room.root/'reports'
                reports.mkdir(exist_ok=True, mode=0o700)
                report = reports/(report_date.strftime('%Y-%m-%d')+'-operations.json')
                if not report.exists():
                    data = diagnostics(room.run('status'), room.root, report_date)
                    from newsroom_commands import write_private
                    write_private(report, data)
                if not 8 <= date.hour < 19:
                    break
                result = subprocess.run(['/bin/zsh', 'automation/scheduled-run.sh'],
                                        env={**os.environ, 'ARENA_NEWSROOM_SUPERVISED': '1'})
                if result.returncode != 0:
                    break
                time.sleep(1)
        finally:
            awake.terminate()
            awake.wait(timeout=5)

if __name__ == '__main__':
    main()
