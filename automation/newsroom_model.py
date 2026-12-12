"""Bounded Claude process group and structured quota handling."""
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
import tempfile
import time

TZ = ZoneInfo('Europe/Istanbul')

def quota_retry(result, date):
    text = str(result.get('result', ''))
    limited = str(result.get('api_error_status','')) == '429' or bool(re.search(r'hit your .*limit|rate.?limit|usage limit', text, re.I))
    if not limited:
        return None
    match = re.search(r'resets?\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b', text, re.I)
    if match:
        hour = int(match[1]) % 12 + (12 if match[3].lower() == 'pm' else 0)
        retry = date.replace(hour=hour, minute=int(match[2] or 0), second=0, microsecond=0)
        if retry <= date:
            retry += timedelta(days=1)
        return retry.timestamp()
    return (date+timedelta(minutes=30)).timestamp()

def terminate_group(process):
    try:
        os.killpg(process.pid, signal.SIGTERM)
        process.wait(timeout=5)
    except subprocess.TimeoutExpired:
        os.killpg(process.pid, signal.SIGKILL)
        process.wait()
    except ProcessLookupError:
        process.wait()

def run_model(command, output, timeout=1800, clock=time.monotonic, now=lambda: datetime.now(TZ)):
    start = clock()
    reason = None
    with Path(output).open('w') as stream:
        process = subprocess.Popen(command, stdout=stream, start_new_session=True)
        try:
            while process.poll() is None:
                if clock()-start >= timeout:
                    reason = 'model_timeout'
                    break
                if not 8 <= now().hour < 19:
                    reason = 'publication_window_closed'
                    break
                time.sleep(1)
        finally:
            if process.poll() is None:
                terminate_group(process)
        return process.returncode, reason

def main():
    def interrupted(signum, frame):
        raise KeyboardInterrupt
    signal.signal(signal.SIGTERM, interrupted)
    output, token = Path(sys.argv[1]), sys.argv[2]
    command = sys.argv[3:]
    from newsroom import Newsroom
    room = Newsroom()
    room.run('renew', token)
    captured_slot = room.run('status')['lease']['slot']
    code, reason = run_model(command, output, int(os.environ.get('ARENA_NEWSROOM_MAX_SECONDS','1800')))
    try:
        result = json.loads(output.read_text())
    except (OSError, ValueError):
        result = {}
    if result.get('is_error') and not reason:
        reason = 'model_api_error'
    retry = quota_retry(result, datetime.now(TZ))
    with room.locked() as state:
        lease = state.get('lease') or {}
        # The model may have already completed the cycle. Identity is captured before launch.
        slot = captured_slot
        cycle = state['cycles'].get(slot)
        if cycle:
            cycle['model_result'] = {'exit_code':code, 'reason':reason,
                                     'quota_retry_at':retry, 'turns':result.get('num_turns'),
                                     'duration_ms':result.get('duration_ms')}
        if retry:
            state['model_retry_after'] = retry
    return 0 if code == 0 and not reason and not retry else 1

if __name__ == '__main__':
    raise SystemExit(main())
