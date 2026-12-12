"""Local scheduling and evidence-based operational reports."""
from datetime import datetime, timedelta
from collections import Counter
import json
from newsroom_workflow import SCHEDULE_HOURS

def pending_slots(state, date):
    queued = set(state.get('catchup', []))
    for offset in (0, 1):
        day = date - timedelta(days=offset)
        for hour in SCHEDULE_HOURS:
            due = day.replace(hour=hour, minute=0, second=0, microsecond=0)
            key = due.strftime('%Y-%m-%dT%H')
            if date-timedelta(hours=24) <= due <= date:
                queued.add(key)
    return sorted(k for k in queued if state['cycles'].get(k, {}).get('status') != 'completed')

def review_reason(event, date):
    if event.get('status') in ('save_intent', 'publish_intent', 'published', 'draft', 'rejected'):
        return None
    first = event.get('published_at') or event.get('first_seen_at') or event.get('created_slot', '')[:13] or event.get('updated_at', '')
    try:
        at = datetime.fromisoformat(first)
        if at.tzinfo is None: at = at.replace(tzinfo=date.tzinfo)
        if date-at > timedelta(hours=72): return 'older_than_72_hours'
    except ValueError:
        pass
    return event.get('review_reason')

def cycle_summary(state, root, slot):
    cycle = state['cycles'].get(slot, {})
    keys = set(cycle.get('new_work', []) + cycle.get('backlog_work', []))
    for old in cycle.get('attempts', []):
        keys.update(old.get('new_work', []) + old.get('backlog_work', []))
    verified = set()
    for file in list((root/'runs'/slot).glob('**/verify-anon*.json')) + list((root/'attempts'/slot).glob('**/verify-anon*.json')):
        try:
            item = json.loads(file.read_text())
            if item.get('status') == 200 and item.get('classification') == 'public_response' and item.get('cookie_sent') is False:
                verified.add(item['url'])
        except (ValueError, OSError, KeyError):
            continue
    published = [key for key in keys if state['events'].get(key, {}).get('status') == 'published'
                 and state['events'][key].get('url') in verified]
    waiting = [key for key in keys if key not in published and state['events'].get(key, {}).get('status') != 'rejected']
    return {'slot': slot, 'status': cycle.get('status'), 'published': len(published), 'pending': len(waiting),
            'backlog_completed': len(set(published) & set(cycle.get('backlog_work', []))),
            'event_keys': sorted(published)}

def diagnostics(state, root, date):
    return {'ok': True, 'schedule': pending_slots(state, date),
            'review': [{'event_key': k, 'reason': reason} for k, e in state['events'].items()
                       if (reason := review_reason(e, date))],
            'cycles': [cycle_summary(state, root, k) for k in state['cycles'] if k.startswith(date.strftime('%Y-%m-%d'))],
            'event_counts': dict(Counter(e['status'] for e in state['events'].values()))}
