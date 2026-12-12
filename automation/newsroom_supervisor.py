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
    import signal
    def interrupted(signum, frame):
        raise KeyboardInterrupt
    signal.signal(signal.SIGTERM, interrupted)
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
                reports = room.root/'reports'
                reports.mkdir(exist_ok=True, mode=0o700)
                from newsroom_commands import write_private
                from newsroom_runtime import day_report, monitoring_report
                state = room.run('status')
                report_date = date if date.hour >= 19 else date-timedelta(days=1)
                report = reports/(report_date.strftime('%Y-%m-%d')+'-operations.json')
                # Replace with the latest evidence, including delayed reconciliations.
                write_private(report,day_report(state,room.root,report_date))
                monitor = reports/'monitoring.json'
                if monitor.exists():
                    started_at=json.loads(monitor.read_text())['started_at']
                else:
                    started_at=date.isoformat()
                write_private(monitor,monitoring_report(state,room.root,date,started_at))
                from newsroom_draft import CmsClient, session_cookie
                from newsroom_postcheck import process_jobs
                from newsroom_review import write_review
                try:
                    checked=process_jobs(room,CmsClient(session_cookie(room)))
                    if checked.get('alerts') and not os.environ.get('ARENA_NEWSROOM_NO_NOTIFY'):
                        message=str(len(checked['alerts']))+' haberde yayın sonrası kontrol sorunu var. Yerel inceleme raporuna bakın.'
                        subprocess.run(['osascript','-e','on run argv','-e','display notification (item 1 of argv) with title "ArenaTurka kalite kontrolü"','-e','end run',message],
                                       stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,check=False)
                    from newsroom_quality import refresh_proposals
                    refresh_proposals(room,CmsClient(session_cookie(room)))
                    write_review(room)
                except (OSError,ValueError,KeyError) as error:
                    print('Local quality processing deferred: '+type(error).__name__,flush=True)
                if not 8 <= date.hour < 19:
                    room.run('scheduled-start')  # Persist missed slots even on a night-time wake.
                    break
                process = subprocess.Popen(['/bin/zsh', 'automation/scheduled-run.sh'],
                                           env={**os.environ, 'ARENA_NEWSROOM_SUPERVISED': '1'}, start_new_session=True)
                try:
                    code = process.wait()
                finally:
                    if process.poll() is None:
                        from newsroom_model import terminate_group
                        terminate_group(process)
                if code != 0:
                    break
                time.sleep(1)
        finally:
            awake.terminate()
            awake.wait(timeout=5)

if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        pass
