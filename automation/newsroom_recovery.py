"""Mechanical checkpoints and read-only reconciliation of uncertain CMS writes."""
from pathlib import Path
from datetime import datetime, timezone
import hashlib
import json

def checkpoint_artifact(room, token, key, stage, data, now=None):
    from newsroom_commands import write_private
    state = room.run('status')
    event = state['events'].get(key)
    if not event or event['status'] in ('published', 'draft', 'rejected', 'save_intent', 'publish_intent'):
        return
    payload = json.dumps(data, ensure_ascii=False, sort_keys=True).encode()
    digest = hashlib.sha256(payload).hexdigest()
    path = room.root/'runs'/state['lease']['slot']/('checkpoint-'+stage+'-'+digest[:20]+'.json')
    if not path.exists():
        write_private(path, data)
    room.run('checkpoint', token, {'event_key': key, 'stage': stage, 'artifact': str(path),
                                  'reason': 'Mechanical evidence captured after successful '+stage}, now=now)

def capture_source(room, token, result, path):
    if not result.get('ok') or not result.get('text'):
        return
    state = room.run('status')
    for key, event in state['events'].items():
        if event.get('source_url') == result.get('url') and event['status'] in ('selected','pending'):
            checkpoint_artifact(room, token, key, 'research', {'source': str(path), 'sha256': hashlib.sha256(path.read_bytes()).hexdigest()})

def prepared_checkpoints(room, token, spec, draft, now=None):
    key = spec['event_key']
    # load_spec has already enforced every current-run source/image decision.
    review = spec.get('media_review')
    if review:
        checkpoint_artifact(room, token, key, 'research', {'sources': review['sources']}, now)
        checkpoint_artifact(room, token, key, 'media', {'review': review, 'cover': draft['cover']}, now)
    checkpoint_artifact(room, token, key, 'prepared', {'draft': draft, 'reason': spec['reason']}, now)
    checkpoint_artifact(room, token, key, 'reviewed', {'checks': ['writing','cover','metadata','duplicate_review'],
                                                    'draft_sha256': hashlib.sha256(json.dumps(draft,sort_keys=True).encode()).hexdigest()}, now)

def reconcile(room, token, key, client, check=None, now=None):
    """GET only. A missing/ambiguous binding remains uncertain and is never recreated."""
    from newsroom_draft import write_evidence, verified_receipt
    event = room.run('status')['events'].get(key, {})
    if event.get('status') not in ('save_intent','publish_intent'):
        return {'ok': False, 'status': 'not_uncertain'}
    room.run('renew', token, now=now)
    status, found = client.get(event_key=key, **({'id': event['cms_id']} if event.get('cms_id') else {}))
    binding = (found or {}).get('binding') or {}
    identity = binding.get('id')
    if status != 200 or not isinstance(identity, int) or binding.get('status') not in ('published','draft'):
        return {'ok': False, 'status': 'uncertain', 'reason': 'No proven CMS binding; no POST attempted'}
    act = lambda action, event=None: room.run(action, token, event, now=now)
    slot = room.run('status')['lease']['slot']
    body = {'id': identity, 'version': binding.get('version'), 'replayed': True}
    result = verified_receipt(act,room,client,key,event['reason'],slot,event,body,
                              event.get('save_request_sha256'),datetime.fromtimestamp(now,timezone.utc) if now else datetime.now(timezone.utc),
                              wanted=binding['status'], changed=True)
    if result.get('ok') and binding['status'] == 'published':
        from anonymous_check import check as anonymous_check
        from newsroom_commands import write_private
        url = room.run('status')['events'][key]['url']
        proof = (check or anonymous_check)(url)
        path = room.root/'runs'/slot/('verify-anon-'+hashlib.sha256(url.encode()).hexdigest()[:10]+'.json')
        write_private(path,proof)
        room.run('public-proof',token,{'event_key':key,'artifact':str(path)},now=now)
    return result
