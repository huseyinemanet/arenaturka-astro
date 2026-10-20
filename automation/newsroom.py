#!/usr/bin/env python3
"""Local ownership and durable event receipts. Does not publish or access CMS data."""
import argparse
from contextlib import contextmanager
from datetime import datetime
import fcntl
import json
import os
from pathlib import Path
import secrets
import tempfile
import time
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1] / '.editorial'
LEASE = 2700

class Newsroom:
    def __init__(self, root=ROOT):
        self.root = Path(root)

    @contextmanager
    def locked(self):
        self.root.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.root.chmod(0o700)
        with os.fdopen(os.open(self.root / '.lock', os.O_CREAT | os.O_RDWR, 0o600), 'r+') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            path = self.root / 'state.json'
            state = json.loads(path.read_text()) if path.exists() else {'version':1, 'lease':None, 'cycles':{}, 'events':{}}
            if state.get('version') != 1 or not isinstance(state.get('events'), dict) or not isinstance(state.get('cycles'), dict):
                raise ValueError('Invalid state; do not reset it.')
            yield state
            fd, tmp = tempfile.mkstemp(dir=self.root)
            try:
                with os.fdopen(fd, 'w') as out:
                    json.dump(state, out, ensure_ascii=False, indent=2)
                    out.flush()
                    os.fsync(out.fileno())
                os.replace(tmp, path)
            finally:
                if os.path.exists(tmp): os.unlink(tmp)

    def run(self, action, token=None, event=None, now=None):
        stamp = time.time() if now is None else now
        date = datetime.fromtimestamp(stamp, ZoneInfo('Europe/Istanbul'))
        slot = date.strftime('%Y-%m-%dT%H')
        with self.locked() as state:
            lease = state['lease']
            if action == 'status':
                return {'ok':True, **state}
            if action == 'start':
                if not 11 <= date.hour <= 17:
                    return {'ok':True,'status':'outside_schedule'}
                if lease and lease['expires'] > stamp:
                    return {'ok':True,'status':'busy'}
                if state['cycles'].get(slot, {}).get('status') == 'completed':
                    return {'ok':True,'status':'completed'}
                token = secrets.token_hex(24)
                state['lease'] = {'token':token,'slot':slot,'expires':stamp+LEASE}
                state['cycles'][slot] = {'status':'running','started_at':date.isoformat()}
                evidence = self.root / 'runs' / slot
                evidence.mkdir(parents=True, exist_ok=True, mode=0o700)
                return {'ok':True,'status':'started','token':token,'slot':slot,'evidence_dir':str(evidence)}
            if not lease or not token or token != lease['token'] or lease['expires'] <= stamp:
                raise ValueError('Missing or expired ownership. Stop all CMS writes.')
            if action == 'renew':
                lease['expires'] = stamp+LEASE
            elif action in ('complete','fail'):
                if action == 'complete' and any(e.get('status') in ('save_intent','publish_intent') for e in state['events'].values()):
                    raise ValueError('Reconcile uncertain CMS writes before completing a cycle.')
                state['cycles'][lease['slot']].update(status='completed' if action=='complete' else 'failed', finished_at=date.isoformat())
                state['lease'] = None
            elif action == 'record':
                if not isinstance(event, dict) or not isinstance(event.get('event_key'), str) or not event['event_key'].strip():
                    raise ValueError('A stable event_key is required.')
                key = event['event_key']
                prior = state['events'].get(key)
                status = event.get('status')
                if status not in ('selected','rejected','pending','save_intent','draft','publish_intent','published'):
                    raise ValueError('Invalid event status.')
                if not event.get('reason'):
                    raise ValueError('Record a specific editorial reason.')
                if prior and prior.get('status') in ('save_intent','publish_intent'):
                    if not event.get('reconciliation_evidence'):
                        raise ValueError('Uncertain CMS write: reconcile before any transition.')
                if prior and prior.get('status') == 'published' and status not in ('published','publish_intent'):
                    raise ValueError('Never reopen a published event; use a new development key.')
                if prior and prior.get('status') == 'published' and status == 'publish_intent' and event.get('cms_id') != prior.get('cms_id'):
                    raise ValueError('Updates must target the existing CMS record.')
                if prior and prior.get('author') and event.get('author',prior['author']) != prior['author']:
                    raise ValueError('The assigned author is immutable.')
                if prior and prior.get('cms_id') and event.get('cms_id',prior['cms_id']) != prior['cms_id']:
                    raise ValueError('CMS identity is immutable.')
                if status in ('draft','published'):
                    if not isinstance(event.get('cms_id'),int) or event['cms_id'] <= 0 or not event.get('verified_at') or not event.get('verification_evidence'):
                        raise ValueError('A verified CMS receipt is required.')
                if status == 'published' and not str(event.get('url','')).startswith('https://arenaturka.com/'):
                    raise ValueError('A canonical public URL is required.')
                state['events'][key] = {**(prior or {}), **event, 'updated_at':date.isoformat()}
            else:
                raise ValueError('Unknown action.')
            return {'ok':True,'status':action}

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action',choices=['start','status','renew','record','complete','fail'])
    parser.add_argument('--token')
    parser.add_argument('--event',type=Path)
    args=parser.parse_args()
    try:
        event=json.loads(args.event.read_text()) if args.event else None
        result=Newsroom().run(args.action,args.token,event)
        print(json.dumps(result,ensure_ascii=False,indent=2))
    except (OSError,ValueError,TypeError,KeyError) as error:
        print(json.dumps({'ok':False,'error':str(error)},ensure_ascii=False))
        return 1
    return 0

if __name__=='__main__':
    raise SystemExit(main())
