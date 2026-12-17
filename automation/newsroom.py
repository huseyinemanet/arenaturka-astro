#!/usr/bin/env python3
"""Newsroom ownership, planning and mechanical helpers; never publishes."""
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
from newsroom_workflow import checkpoint, source_result, resume_plan, resource_capacity, BLOCKERS, DEFAULT_LIMITS, SCHEDULE_HOURS

ROOT = Path(__file__).resolve().parents[1] / '.editorial'
LEASE = 2700

class Newsroom:
    def __init__(self, root=ROOT):
        self.root = Path(root)

    @contextmanager
    def locked(self, write=True):
        self.root.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.root.chmod(0o700)
        with os.fdopen(os.open(self.root / '.lock', os.O_CREAT | os.O_RDWR, 0o600), 'r+') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            path = self.root / 'state.json'
            state = json.loads(path.read_text()) if path.exists() else {'version':1, 'lease':None, 'cycles':{}, 'events':{}}
            if state.get('version') != 1 or not isinstance(state.get('events'), dict) or not isinstance(state.get('cycles'), dict):
                raise ValueError('Invalid state; do not reset it.')
            if not isinstance(state.get('sources', {}), dict):
                raise ValueError('Invalid source state; do not reset it.')
            yield state
            if not write:
                return
            fd, tmp = tempfile.mkstemp(dir=self.root)
            try:
                with os.fdopen(fd, 'w') as out:
                    json.dump(state, out, ensure_ascii=False, indent=2)
                    out.flush()
                    os.fsync(out.fileno())
                os.replace(tmp, path)
            finally:
                if os.path.exists(tmp): os.unlink(tmp)

    def run(self, action, token=None, event=None, now=None, manual_reason=None, reason=None, apply=False, limits=None, target_slot=None):
        if os.environ.get('ARENA_NEWSROOM_MANAGED')=='1' and action in ('start','manual-start','scheduled-start'):
            raise ValueError('Headless workers cannot start or replace a run. Use the supplied ownership only.')
        stamp = time.time() if now is None else now
        date = datetime.fromtimestamp(stamp, ZoneInfo('Europe/Istanbul'))
        slot = date.strftime('%Y-%m-%dT%H')
        with self.locked(write=action not in ('status', 'plan', 'backlog', 'prune')) as state:
            lease = state['lease']
            if action == 'scheduled-start':
                from newsroom_runtime import pending_slots
                state['catchup'] = pending_slots(state, date)
                if not 8 <= date.hour < 19:
                    return {'ok': True, 'status': 'outside_schedule'}
                from newsroom_model import providers_waiting
                if providers_waiting(state, stamp):
                    return {'ok': True, 'status': 'cooldown'}
                current = slot if date.hour in SCHEDULE_HOURS else None
                eligible = [key for key in state['catchup'] if state['cycles'].get(key, {}).get('retry_after', 0) <= stamp]
                choices = ([current] if current in eligible else []) + eligible
                if not choices:
                    return {'ok': True, 'status': 'completed'}
                target_slot = choices[0]
                action = 'start'
            if action == 'status':
                return {'ok':True, **state}
            if action == 'prune':
                # Held under the state lock so no checkpoint can reference a file mid-delete.
                from newsroom_workflow import prune_runs
                return {'ok':True, 'status':'prune', **prune_runs(state, self.root, date, apply=apply)}
            if action in ('plan', 'backlog'):
                return {'ok':True, **resume_plan(state, self.root, date)}
            if action in ('start', 'manual-start', 'scheduled-start'):
                chosen = dict(DEFAULT_LIMITS)
                for name, value in (limits or {}).items():
                    if name not in chosen or not isinstance(value, int) or not 0 <= value <= DEFAULT_LIMITS[name]:
                        raise ValueError(f'Run limit {name} must be 0-{DEFAULT_LIMITS.get(name)}.')
                    chosen[name] = value
                if action == 'manual-start':
                    if not isinstance(manual_reason, str) or not manual_reason.strip():
                        raise ValueError('Manual start requires the explicit user instruction.')
                    slot = date.strftime('%Y-%m-%dT%H%M%S') + '-manual-' + secrets.token_hex(4)
                elif target_slot:
                    slot = target_slot
                elif date.hour not in SCHEDULE_HOURS:
                    return {'ok':True,'status':'outside_schedule'}
                if lease and lease['expires'] > stamp:
                    return {'ok':True,'status':'busy'}
                if state['cycles'].get(slot, {}).get('status') == 'completed':
                    return {'ok':True,'status':'completed'}
                first_daily_start = not any(c.get('started_at','').startswith(date.date().isoformat()) for c in state['cycles'].values())
                # Expiry is reconciled here; preserve prior attempts rather than leaving
                # misleading running records or overwriting their history on retry.
                # No live lease exists at this point, so every running record is stale,
                # including ones whose lease was replaced before this reconciliation existed.
                for stale in state['cycles'].values():
                    if stale.get('status') == 'running':
                        stale.update(status='interrupted', reason='ownership_expired', finished_at=date.isoformat())
                previous = state['cycles'].get(slot)
                attempts = list(previous.get('attempts', [])) if previous else []
                if previous:
                    import shutil
                    prior_dir = self.root/'runs'/slot
                    if prior_dir.exists():
                        history = self.root/'attempts'/slot/str(len(attempts)+1)
                        if not history.exists():
                            shutil.copytree(prior_dir, history)
                    attempts.append({k:v for k,v in previous.items() if k != 'attempts'})
                token = secrets.token_hex(24)
                state['lease'] = {'token':token,'slot':slot,'expires':stamp+LEASE}
                state['cycles'][slot] = {'status':'running','started_at':date.isoformat(), 'attempts':attempts, 'limits':chosen, 'new_work': (previous or {}).get('new_work', []), 'backlog_work': (previous or {}).get('backlog_work', [])}
                if target_slot:
                    state['cycles'][slot]['quality_version']=1
                    state['cycles'][slot]['trigger'] = 'scheduled' if target_slot == date.strftime('%Y-%m-%dT%H') else 'catchup'
                if action == 'manual-start':
                    state['cycles'][slot].update(trigger='explicit_user', manual_reason=manual_reason.strip())
                evidence = self.root / 'runs' / slot
                evidence.mkdir(parents=True, exist_ok=True, mode=0o700)
                return {'ok':True,'status':'started','token':token,'slot':slot,'evidence_dir':str(evidence),
                        'first_daily_start':first_daily_start,'limits': chosen}
            if not lease or not token or token != lease['token'] or lease['expires'] <= stamp:
                raise ValueError('Missing or expired ownership. Stop all CMS writes.')
            # Any authenticated command proves the owner is alive. Extending here keeps a
            # working run from expiring between explicit renews; an idle or crashed run
            # still expires, and a refused command rolls back with the transaction.
            lease['expires'] = max(lease['expires'], stamp+LEASE)
            cycle = state['cycles'][lease['slot']]
            if action in ('record', 'save_intent') and not 8 <= date.hour < 19:
                if not event or event.get('status') in ('selected', 'save_intent', 'publish_intent'):
                    raise ValueError('Publication window closed; resume after 08:00.')
            if action in ('record', 'checkpoint') and isinstance(event, dict):
                key = event.get('event_key')
                prior = state['events'].get(key)
                # Discovery-only pending receipts do not consume a writing slot.
                working = action == 'checkpoint' or event.get('status') in ('selected', 'save_intent', 'draft')
                if working:
                    if key not in cycle.get('new_work', []) + cycle.get('backlog_work', []) and stamp-cycle.get('model_started_at', stamp) >= 1500:
                        raise ValueError('New story deadline reached; finish existing work.')
                    new_keys = cycle.setdefault('new_work', [])
                    old_keys = cycle.setdefault('backlog_work', [])
                    if key not in new_keys + old_keys:
                        is_new = prior is None or prior.get('created_slot') == lease['slot']
                        limits_now = cycle.get('limits') or DEFAULT_LIMITS
                        bucket, limit = (new_keys, limits_now['new']) if is_new else (old_keys, limits_now['backlog'])
                        if len(bucket) >= limit:
                            raise ValueError('Cycle work limit reached; retain remaining work for the next scheduled run.')
                        bucket.append(key)
            if action == 'model-start':
                cycle['model_started_at'] = stamp
            if action == 'renew':
                lease['expires'] = stamp+LEASE
            elif action == 'checkpoint':
                checkpoint(state, self.root, event, date)
            elif action == 'source':
                source_result(state, self.root, event, date)
            elif action == 'resources':
                result = resource_capacity(self.root, event)
                result['observed_at'] = date.isoformat()
                state['cycles'][lease['slot']]['browser_resources'] = result
                return {'ok':True,'status':action, **result}
            elif action in ('complete','fail'):
                if action == 'complete' and any(e.get('status') in ('save_intent','publish_intent') for e in state['events'].values()):
                    raise ValueError('Reconcile uncertain CMS writes before completing a cycle.')
                if action == 'fail' and (not isinstance(reason, str) or not reason.strip()):
                    raise ValueError('fail requires --reason with the specific technical cause or unread source windows.')
                if os.environ.get('ARENA_NEWSROOM_MANAGED')=='1':
                    cycle['completion_requested']={'action':action,'reason':reason,'requested_at':date.isoformat()}
                    return {'ok':True,'status':'completion_requested','note':'Runner closes ownership after the model and all tool work exit.'}
                outcome = {'status': 'completed' if action=='complete' else 'failed', 'finished_at': date.isoformat()}
                if action == 'fail':
                    outcome['reason'] = reason.strip()[:1000]
                for key in set(cycle.get('new_work', []) + cycle.get('backlog_work', [])):
                    item = state['events'].get(key, {})
                    if item.get('status') == 'selected':
                        count = item.get('retry_count', 0)+1
                        from datetime import timedelta
                        item.update(status='pending', blocker='transient', retry_count=count,
                                    last_attempt_at=date.isoformat(), last_error=item.get('last_error') or 'Interrupted before publication',
                                    retry_after=(date+timedelta(hours=(1,3,6)[min(count-1,2)])).isoformat())
                        if count >= 4:
                            item['review_reason']='retry_exhausted'
                state['cycles'][lease['slot']].update(outcome)
                from newsroom_runtime import cycle_summary
                cycle['summary'] = cycle_summary(state, self.root, lease['slot'])
                cycle['outcome'] = ('partial' if cycle['summary']['pending'] else
                                    'no_news' if not cycle['summary']['published'] else 'completed') if action == 'complete' else 'failed'
                if action == 'fail':
                    state['cycles'][lease['slot']]['retry_after'] = stamp + 1800
                state['lease'] = None
                from newsroom_workflow import archive_old, prune_runs
                archived = archive_old(state, self.root, date, keep_slot=lease['slot'])
                # Retention is housekeeping: a filesystem error is reported, never allowed
                # to keep a finished run open.
                try:
                    pruned = prune_runs(state, self.root, date, apply=True)
                except OSError as error:
                    pruned = {'error': str(error)[:200]}
                return {'ok':True, 'status':action, 'archived':archived, 'pruned':pruned}
            elif action == 'model-start':
                pass
            elif action == 'validation-error':
                item=state['events'].get(event['event_key'])
                if item and item['status'] in ('selected','pending'):
                    item.update(last_error=str(event['reason'])[:1000],waiting_for=event.get('waiting_for','claim_review'),
                                last_validation_error_at=date.isoformat())
            elif action == 'queue-postcheck':
                item=state['events'][event['event_key']]
                if item['status']!='published':raise ValueError('Only published events can be checked')
                expected=event['expected']
                key=str(expected['id'])+'-'+str(expected['version'])
                state.setdefault('postchecks',{}).setdefault(key,{'event_key':event['event_key'],'url':item['url'],
                            'expected':expected,'status':'pending','queued_at':date.isoformat()})
                item['postcheck_status']='pending'
            elif action == 'quality-proof':
                from newsroom_workflow import evidence_file
                artifact=evidence_file(self.root,event['artifact'])
                proof=json.loads(Path(artifact['path']).read_text())
                if proof.get('event_key')!=event['event_key'] or proof.get('status')!='passed':
                    raise ValueError('Quality proof does not match event')
                state['events'][event['event_key']]['claim_review_evidence']=artifact
            elif action == 'public-proof':
                from newsroom_workflow import evidence_file
                artifact = evidence_file(self.root, event['artifact'])
                proof = json.loads(Path(artifact['path']).read_text())
                item = state['events'][event['event_key']]
                if item['status'] != 'published' or proof.get('url') != item.get('url') or proof.get('cookie_sent') is not False or proof.get('classification') != 'public_response' or proof.get('status') != 200:
                    raise ValueError('Public proof does not match a verified published event')
                item['public_verification'] = {**artifact, 'checked_at': date.isoformat()}
                verified_work = cycle.setdefault('verified_work', [])
                if event['event_key'] not in verified_work:
                    verified_work.append(event['event_key'])
                item.setdefault('progress', {})['anonymous'] = {**artifact, 'checked_at': date.isoformat()}
            elif action == 'record':
                if not isinstance(event, dict) or not isinstance(event.get('event_key'), str) or not event['event_key'].strip():
                    raise ValueError('A stable event_key is required.')
                key = event['event_key']
                if key in state.get('archived_events', {}):
                    raise ValueError('This event is archived as finished; use a new development key.')
                prior = state['events'].get(key)
                status = event.get('status')
                if status not in ('selected','rejected','pending','save_intent','draft','publish_intent','published'):
                    raise ValueError('Invalid event status.')
                if event.get('blocker') is not None and event['blocker'] not in BLOCKERS:
                    raise ValueError('Invalid event blocker.')
                if event.get('blocker') == 'transient' and event.get('retry_after'):
                    retry = datetime.fromisoformat(event['retry_after'])
                    if retry.tzinfo is None:
                        raise ValueError('Retry time must be timezone-aware.')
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
                if prior and prior.get('blocker') in BLOCKERS and event.get('blocker', prior.get('blocker')) is None:
                    from newsroom_workflow import evidence_file
                    evidence_file(self.root, event['condition_change_evidence'])
                from datetime import timedelta
                metadata = {'first_seen_at': (prior or {}).get('first_seen_at', (prior or {}).get('created_slot','')[:13] or date.isoformat())}
                if prior is None and event.get('source_url') and (self.root/'discovery.json').exists():
                    discovery = json.loads((self.root/'discovery.json').read_text())
                    source = next((item for item in discovery.get('queue',[]) if item['url'] == event['source_url']), {})
                    for name in ('published_at','section'):
                        if source.get(name) and not event.get(name):
                            metadata[name] = source[name]
                if status == 'published':
                    metadata['published_slot'] = (prior or {}).get('published_slot', lease['slot'])

                if status == 'pending' and event.get('blocker') == 'transient' and not event.get('retry_after'):
                    count = (prior or {}).get('retry_count', 0) + 1
                    metadata.update(retry_count=count, last_error=event['reason'], last_attempt_at=date.isoformat())
                    if count >= 4:
                        metadata.update(review_reason='retry_exhausted')
                    else:
                        metadata.update(retry_after=(date+timedelta(hours=(1,3,6)[count-1])).isoformat())
                observed = cycle.setdefault('observed_work', [])
                if key not in observed:
                    observed.append(key)
                state['events'][key] = {**(prior or {}), **event, **metadata, 'updated_at':date.isoformat(),
                                       'created_slot': (prior or {}).get('created_slot', lease['slot'])}
                if status in ('published','draft') and Path(event['verification_evidence']).is_file():
                    state['events'][key].setdefault('progress', {})['saved'] = {
                        'path': event['verification_evidence'],
                        'sha256': __import__('hashlib').sha256(Path(event['verification_evidence']).read_bytes()).hexdigest(),
                        'checked_at': date.isoformat()}
            else:
                raise ValueError('Unknown action.')
            return {'ok':True,'status':action}

def main():
    import sys
    if len(sys.argv) > 1 and sys.argv[1] in ('health', 'catchup-plan', 'review-list', 'summary', 'daily-report', 'notification', 'review-report', 'postcheck'):
        from newsroom_runtime import diagnostics, day_report, cycle_summary, notification
        parser = argparse.ArgumentParser()
        parser.add_argument('action')
        parser.add_argument('--slot')
        parser.add_argument('--date')
        args=parser.parse_args()
        room=Newsroom()
        state=room.run('status')
        date=datetime.now(ZoneInfo('Europe/Istanbul'))
        if args.date:
            date=datetime.fromisoformat(args.date).replace(tzinfo=ZoneInfo('Europe/Istanbul'))
        if args.action == 'notification':
            print(notification(state,room.root,args.slot))
            return 0
        if args.action=='review-report':
            from newsroom_review import write_review
            print(json.dumps(write_review(room),ensure_ascii=False))
            return 0
        if args.action=='postcheck':
            from newsroom_postcheck import process_jobs
            from newsroom_draft import CmsClient,session_cookie
            print(json.dumps(process_jobs(room,CmsClient(session_cookie(room))),ensure_ascii=False))
            return 0
        result=diagnostics(state,room.root,date)
        if args.action == 'catchup-plan':
            result={'ok':True,'schedule':result['schedule']}
        elif args.action == 'review-list':
            result={'ok':True,'review':result['review']}
        elif args.action == 'summary' and args.slot:
            result=cycle_summary(state,room.root,args.slot)
        elif args.action == 'daily-report':
            result=day_report(state,room.root,date)
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0
    from newsroom_commands import dispatch, COMMANDS
    if len(sys.argv) > 1 and sys.argv[1] in COMMANDS:
        return dispatch(sys.argv[1:], Newsroom())
    if len(sys.argv) > 1 and sys.argv[1] == 'session':
        # Read-only CMS session probe; needs no run ownership and writes nothing.
        from newsroom_draft import session_status
        result = session_status(Newsroom())
        print(json.dumps({'ok': result['status'] == 'ok', 'cms_session': result}, ensure_ascii=False, indent=2))
        return 0 if result['status'] == 'ok' else 1
    if len(sys.argv) > 1 and sys.argv[1] == 'token':
        # token create|status|revoke: needs a human administrator session (cms-cookie), never the token itself.
        from newsroom_draft import manage_token, CmsClient, session_cookie
        parser = argparse.ArgumentParser(description='Manage the long-lived newsroom automation token.')
        parser.add_argument('command'); parser.add_argument('action', choices=['create', 'status', 'revoke'])
        args = parser.parse_args()
        try:
            room = Newsroom()
            result = manage_token(room, args.action, CmsClient(session_cookie(room, allow_token=False)))
        except (OSError, ValueError, TypeError, KeyError) as error:
            result = {'ok': False, 'error': str(error)}
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0 if result.get('ok') else 1
    if len(sys.argv) > 1 and sys.argv[1] == 'import-image':
        from newsroom_draft import import_image, CmsClient, session_cookie
        parser = argparse.ArgumentParser(description='Import one publisher image into the media library (no post changes).')
        parser.add_argument('action'); parser.add_argument('source_url')
        parser.add_argument('--alt', required=True); parser.add_argument('--token', required=True)
        args = parser.parse_args()
        try:
            room = Newsroom()
            result = import_image(room, args.token, args.source_url, args.alt, CmsClient(session_cookie(room)))
        except (OSError, ValueError, TypeError, KeyError) as error:
            result = {'ok': False, 'error': str(error)}
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0 if result.get('ok') else 1
    if len(sys.argv) > 1 and sys.argv[1] in ('game-find', 'game-add', 'game-profile', 'game-info'):
        from newsroom_draft import CmsClient, session_cookie
        import newsroom_games as games
        parser = argparse.ArgumentParser(description='Find or add a catalog game and store its Turkish description/story.')
        parser.add_argument('action'); parser.add_argument('name', nargs='?')
        parser.add_argument('--token', required=True); parser.add_argument('--igdb-id', type=int)
        parser.add_argument('--game-id', type=int); parser.add_argument('--summary-file'); parser.add_argument('--storyline-file')
        args = parser.parse_args()
        try:
            room = Newsroom(); client = CmsClient(session_cookie(room))
            read = lambda path: Path(path).read_text().strip() if path else ''
            if args.action == 'game-find':
                result = {'ok': True, 'games': games.find_game(client, args.name)}
            elif args.action == 'game-add':
                result = games.add_game(room, args.token, args.name, args.igdb_id, client)
            elif args.action == 'game-info':
                result = {'ok': True, **games.game_profile(room, args.token, args.game_id, client)}
            else:
                result = games.save_turkish_profile(room, args.token, args.game_id, read(args.summary_file), read(args.storyline_file), client)
        except (OSError, ValueError, TypeError, KeyError) as error:
            result = {'ok': False, 'error': str(error)}
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0 if result.get('ok') else 1
    if len(sys.argv) > 1 and sys.argv[1] == 'save-draft':
        from newsroom_draft import main as save_draft
        return save_draft(sys.argv[1:])
    parser=argparse.ArgumentParser(description=__doc__, epilog='Helpers: scan, albums, tags, internal-links, verify-anon, report, save-draft. Use COMMAND --help.')
    parser.add_argument('action',choices=['scheduled-start','start','manual-start','status','plan','backlog','model-start','renew','record','checkpoint','source','resources','complete','fail','prune'])
    parser.add_argument('--apply', action='store_true', help='prune only: actually delete; without it prune reports what it would delete.')
    parser.add_argument('--max-new', type=int, help='start/manual-start: new-story limit for this run (0-10, default 10).')
    parser.add_argument('--max-backlog', type=int, help='start/manual-start: continuation limit for this run (0-3, default 3).')
    parser.add_argument('--manual-reason', help='Explicit user instruction for this one manual run; never use from a heartbeat.')
    parser.add_argument('--token')
    parser.add_argument('--reason', help='Required for fail: the specific technical cause or the unread source windows.')
    parser.add_argument('--event',type=Path)
    parser.add_argument('--full', action='store_true', help='Include unchanged waiting/history details (diagnostics only).')
    args=parser.parse_args()
    try:
        event=json.loads(args.event.read_text()) if args.event else None
        if args.manual_reason and args.action != 'manual-start':
            raise ValueError('--manual-reason is only valid for manual-start.')
        if args.reason and args.action != 'fail':
            raise ValueError('--reason is only valid for fail.')
        if args.apply and args.action != 'prune':
            raise ValueError('--apply is only valid for prune.')
        limits = {k: v for k, v in (('new', args.max_new), ('backlog', args.max_backlog)) if v is not None}
        if limits and args.action not in ('start', 'manual-start', 'scheduled-start'):
            raise ValueError('--max-new/--max-backlog are only valid when starting a run.')
        if args.action == 'record' and isinstance(event, list):
            # Batch decisions (e.g. many rejections) in one call; each item is validated on its own.
            room, results = Newsroom(), []
            for item in event:
                try:
                    results.append({'event_key': item.get('event_key'), **room.run('record', args.token, item)})
                except (ValueError, TypeError, KeyError) as error:
                    results.append({'event_key': item.get('event_key') if isinstance(item, dict) else None, 'ok': False, 'error': str(error)})
            result = {'ok': all(r.get('ok') for r in results), 'results': results}
        else:
            result=Newsroom().run(args.action,args.token,event,manual_reason=args.manual_reason,reason=args.reason,apply=args.apply,limits=limits)
        if args.action in ('plan', 'backlog') and not args.full:
            from newsroom_workflow import compact_plan
            result = compact_plan(result)
        print(json.dumps(result,ensure_ascii=False,indent=2))
    except (OSError,ValueError,TypeError,KeyError) as error:
        print(json.dumps({'ok':False,'error':str(error)},ensure_ascii=False))
        return 1
    return 0

if __name__=='__main__':
    raise SystemExit(main())
