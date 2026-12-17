"""Bounded provider handoff, shared ownership and ChatGPT-only Codex fallback."""
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
import time
import tempfile

TZ = ZoneInfo('Europe/Istanbul')

def quota_retry(result, date):
    text = str(result.get('result', ''))
    limited = str(result.get('api_error_status','')) == '429' or bool(re.search(r'hit your .*limit|rate.?limit|usage limit', text, re.I))
    if not limited:
        return None
    match = re.search(r'resets?\s+(?:(?P<month>[A-Za-z]{3})\s+(?P<day>\d{1,2})\s+(?:at\s+)?)?(?P<hour>\d{1,2})(?::(?P<minute>\d{2}))?\s*(?P<period>am|pm)\b', text, re.I)
    if match:
        hour = int(match['hour']) % 12 + (12 if match['period'].lower() == 'pm' else 0)
        retry = date.replace(hour=hour, minute=int(match['minute'] or 0), second=0, microsecond=0)
        if match['month']:
            try:
                month = datetime.strptime(match['month'], '%b').month
                retry = retry.replace(month=month, day=int(match['day']))
                if retry <= date:
                    retry = retry.replace(year=retry.year+1)
            except ValueError:
                return (date+timedelta(minutes=30)).timestamp()
        elif retry <= date:
            retry += timedelta(days=1)
        return retry.timestamp()
    return (date+timedelta(minutes=30)).timestamp()

def terminate_group(process):
    """Drain the whole owned group, including tools surviving their parent."""
    try:
        os.killpg(process.pid, signal.SIGTERM)
    except ProcessLookupError:
        process.wait()
        return
    until = time.monotonic()+5
    while time.monotonic() < until:
        process.poll()  # Reap the parent before checking for remaining tools.
        try:
            os.killpg(process.pid, 0)
        except ProcessLookupError:
            process.wait()
            return
        time.sleep(0.05)
    try:
        os.killpg(process.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    process.wait()

def run_model(command, output, timeout=1800, clock=time.monotonic, now=lambda: datetime.now(TZ), env=None, cwd=None):
    start = clock()
    reason = None
    with Path(output).open('w') as stream:
        if timeout <= 0:
            return 1, 'model_timeout'
        if not 8 <= now().hour < 19:
            return 1, 'publication_window_closed'
        process = subprocess.Popen(command, stdout=stream, stdin=subprocess.DEVNULL, start_new_session=True, env=env, cwd=cwd)
        try:
            while process.poll() is None:
                if clock()-start >= timeout:
                    reason = 'model_timeout'
                    break
                if not 8 <= now().hour < 19:
                    reason = 'publication_window_closed'
                    break
                try:
                    process.wait(timeout=0.25)
                except subprocess.TimeoutExpired:
                    pass
        finally:
            terminate_group(process)
        return process.returncode, reason

def provider_retry(state, provider):
    legacy = state.get('model_retry_after', 0) if provider == 'claude' else 0
    return state.get('provider_retry_after', {}).get(provider, legacy)


def providers_waiting(state, stamp):
    return all(provider_retry(state, p) > stamp for p in ('claude', 'codex'))


def select_provider(state, stamp):
    return 'claude' if provider_retry(state, 'claude') <= stamp else 'codex'


def save_result(room, token, slot, provider, code, reason, result, retry, stamp):
    with room.locked() as state:
        lease = state.get('lease') or {}
        if lease.get('token') != token or lease.get('slot') != slot:
            raise ValueError('Model ownership changed; do not close another run')
        cycle = state['cycles'][slot]
        entry = {'provider':provider, 'exit_code':code, 'reason':reason,
                 'quota_retry_at':retry, 'turns':result.get('num_turns'),
                 'duration_ms':result.get('duration_ms'), 'usage':result.get('usage'), 'finished_at':stamp}
        cycle.setdefault('model_attempts', []).append(entry)
        cycle['model_result'] = entry
        cooldowns = state.setdefault('provider_retry_after', {})
        if retry:
            cooldowns[provider] = retry
        elif code == 0 and not reason:
            cooldowns[provider] = 0
            if provider == 'claude':
                state.pop('model_retry_after', None)
        elif provider == 'codex':
            # Login/CLI failures must not cause a tight catch-up retry loop.
            cooldowns[provider] = stamp+1800


def execute(room, token, output, claude_command, run=run_model, now=lambda: datetime.now(TZ)):
    from newsroom_codex import codex_binary, chatgpt_env, require_chatgpt, command, parse_result
    room.run('renew', token)
    state = room.run('status')
    slot = state['lease']['slot']
    started = state['cycles'][slot].get('model_started_at', now().timestamp())
    deadline = started + min(1800, int(os.environ.get('ARENA_NEWSROOM_MAX_SECONDS', '1800')))
    provider = select_provider(state, now().timestamp())
    root = Path(__file__).resolve().parents[1]
    for _ in range(2):
        remaining = deadline-now().timestamp()
        if remaining <= 0 or not 8 <= now().hour < 19:
            save_result(room,token,slot,provider,1,'model_timeout',{},None,now().timestamp())
            return 1
        if provider_retry(room.run('status'),provider) > now().timestamp():
            save_result(room,token,slot,provider,1,'provider_cooldown',{},None,now().timestamp())
            return 1
        path = output.with_name(output.stem+'.'+provider+output.suffix)
        result, code, reason = {}, 1, None
        try:
            if provider == 'claude':
                code, reason = run(claude_command,path,remaining)
                try:
                    result = json.loads(path.read_text())
                    if not isinstance(result, dict):
                        result = {}
                        reason = reason or 'invalid_model_output'
                except (OSError,ValueError):
                    reason = reason or 'invalid_model_output'
            else:
                binary = codex_binary()
                if not binary:
                    raise ValueError('codex_cli_not_found')
                with tempfile.TemporaryDirectory(prefix='arena-newsroom-codex-') as cwd:
                    env = chatgpt_env()
                    require_chatgpt(binary,env,cwd)
                    # A fresh brief reconciles uncertain writes before the new model works.
                    brief_path = path.with_suffix('.brief.json')
                    try:
                        refresh_code, refresh_reason = run([sys.executable,'-B',str(root/'automation/newsroom.py'),
                            'brief','--token',token],brief_path,max(0,deadline-now().timestamp()),cwd=root)
                        brief = json.loads(brief_path.read_text())
                        if refresh_code or refresh_reason or brief.get('ok') is False or brief.get('cms_session',{}).get('status') != 'ok':
                            raise ValueError('fallback_brief_failed')
                    finally:
                        brief_path.unlink(missing_ok=True)
                    with room.locked() as current:
                        if (current.get('lease') or {}).get('token') != token:
                            raise ValueError('Model ownership changed')
                        current['cycles'][slot].pop('completion_requested', None)
                    prompt = claude_command[claude_command.index('-p')+1]
                    code, reason = run(command(binary,root,token,slot,prompt),path,
                                       max(0,deadline-now().timestamp()),env=env,cwd=cwd)
                    result = parse_result(path)
        except (OSError, ValueError, subprocess.TimeoutExpired) as error:
            # Store stable failure classes, never command/env/credential contents.
            reason = str(error) if isinstance(error,ValueError) else type(error).__name__
        if result.get('is_error') and not reason:
            reason = 'model_api_error'
        retry = quota_retry(result,now()) if code != 0 or result.get('is_error') or str(result.get('api_error_status','')) == '429' else None
        save_result(room,token,slot,provider,code,reason,result,retry,now().timestamp())
        if provider == 'claude' and retry:
            provider = 'codex'
            continue
        return 0 if code == 0 and not reason and not retry else 1
    return 1


def main():
    def interrupted(signum, frame):
        raise KeyboardInterrupt
    signal.signal(signal.SIGTERM, interrupted)
    from newsroom import Newsroom
    return execute(Newsroom(),sys.argv[2],Path(sys.argv[1]),sys.argv[3:])


if __name__ == '__main__':
    raise SystemExit(main())
