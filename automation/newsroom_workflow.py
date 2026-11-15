"""Durable, local-only recovery planning. Never performs browser or CMS writes."""
import hashlib
from datetime import datetime, timedelta
from pathlib import Path

STAGES = ('research', 'media', 'prepared', 'reviewed', 'saved', 'preview', 'anonymous')
BLOCKERS = ('policy_blocked', 'full_text_required', 'human_action', 'transient')


def evidence_file(root, name, digest=None):
    path = Path(name).resolve()
    if not path.is_relative_to(root.resolve()) or not path.is_file():
        raise ValueError('Evidence must be an existing private .editorial file.')
    actual = hashlib.sha256(path.read_bytes()).hexdigest()
    if digest and digest != actual:
        raise ValueError('Evidence changed; reread before checkpointing.')
    return {'path': str(path), 'sha256': actual}


def checkpoint(state, root, item, date):
    key = item['event_key']
    event = state['events'].get(key)
    if not event or event['status'] in ('draft', 'published', 'rejected'):
        raise ValueError('Checkpoint requires an existing unfinished event.')
    stage = item['stage']
    if stage not in STAGES or not item.get('reason'):
        raise ValueError('Valid stage and topic-specific reason required.')
    if event['status'] in ('save_intent', 'publish_intent'):
        raise ValueError('Reconcile uncertain CMS save before checkpointing.')
    # References only: never persist cookies, CSRF/session tokens or fresh versions.
    artifact = evidence_file(root, item['artifact'], item.get('sha256'))
    progress = dict(event.get('progress', {}))
    # Replacing an earlier artifact invalidates dependent work and its old review.
    old = progress.get(stage)
    if old and old['sha256'] != artifact['sha256']:
        for later in STAGES[STAGES.index(stage)+1:]:
            progress.pop(later, None)
    progress[stage] = {**artifact, 'reason': item['reason'], 'checked_at': date.isoformat()}
    event.update(progress=progress, updated_at=date.isoformat())


def source_result(state, root, item, date):
    key, status = item['source'], item['status']
    if status not in ('ok', 'policy_blocked', 'full_text_required', 'transient'):
        raise ValueError('Invalid source access status.')
    if not key or not item.get('reason'):
        raise ValueError('Source and reason required.')
    artifact = evidence_file(root, item['artifact'])
    sources = state.setdefault('sources', {})
    old = sources.get(key, {})
    if old.get('status') == 'policy_blocked' and status != 'policy_blocked':
        # No timer silently clears a policy denial; require evidence of actual change.
        evidence_file(root, item['policy_change_evidence'])
    result = {**old, 'status': status, 'reason': item['reason'],
              'evidence': artifact, 'checked_at': date.isoformat()}
    if status == 'ok':
        if item.get('window_covered') is not True:
            raise ValueError('Only a fully read source window advances its watermark.')
        through = datetime.fromisoformat(item['covered_through'])
        if through.tzinfo is None or through > date:
            raise ValueError('Source watermark must be timezone-aware and not future.')
        previous = old.get('covered_through')
        if previous and through < datetime.fromisoformat(previous):
            raise ValueError('Source watermark cannot go backwards.')
        result.update(covered_through=through.isoformat(), retry_after=None)
    elif status in ('transient', 'full_text_required'):
        result['retry_after'] = (date + timedelta(hours=1)).isoformat()
    else:
        result['retry_after'] = None
    sources[key] = result


def resume_plan(state, root, date):
    ready, waiting, reconcile, delivered = [], [], [], []
    for key, event in sorted(state['events'].items(), key=lambda pair: pair[1].get('updated_at', '')):
        status = event.get('status')
        if status in ('draft', 'published', 'rejected'):
            delivered.append(key)
            continue
        job = {'event_key': key, 'cms_id': event.get('cms_id'), 'reason': event.get('reason')}
        if status in ('save_intent', 'publish_intent'):
            reconcile.append({**job, 'next_action': 'reconcile_in_CMS_never_create_again'})
            continue
        # Older receipts keep their identities and evidence. Classify their existing
        # explicit outcomes without resetting or reopening the events.
        legacy_blockers = {'external_policy_block':'policy_blocked',
                           'legitimate_full_text_needed':'full_text_required',
                           'published_correction_authority':'human_action'}
        blocker = event.get('blocker') if 'blocker' in event else legacy_blockers.get(event.get('outcome'))
        if blocker in BLOCKERS:
            retry = event.get('retry_after')
            if blocker != 'transient' or (retry and date < datetime.fromisoformat(retry)):
                waiting.append({**job, 'blocker': blocker, 'retry_after': retry})
                continue
        valid, invalid = [], []
        for stage in STAGES:
            saved = event.get('progress', {}).get(stage)
            if not saved:
                break
            try:
                evidence_file(root, saved['path'], saved['sha256'])
                valid.append(stage)
            except (ValueError, OSError):
                invalid.append(stage)
                break
        next_stage = STAGES[len(valid)] if len(valid) < len(STAGES) else 'verify_CMS_and_record_draft'
        # An existing ID is never permission to create or modify a published record.
        ready.append({**job, 'next_action': next_stage, 'valid_stages': valid,
                      'invalid_stages': invalid, 'must_reread_CMS': True})
    sources = state.get('sources', {})
    source_resume, source_waiting = [], []
    for key, source in sources.items():
        retry = source.get('retry_after')
        blocked = source['status'] == 'policy_blocked' or (
            source['status'] in ('transient', 'full_text_required') and retry and date < datetime.fromisoformat(retry))
        (source_waiting if blocked else source_resume).append(key)
    inventories = [(cycle.get('browser_resources', {}).get('observed_at', ''),
                    cycle['browser_resources']) for cycle in state['cycles'].values()
                   if cycle.get('browser_resources')]
    last_resources = max(inventories, key=lambda entry: entry[0])[1] if inventories else None
    cycle = state['cycles'].get((state.get('lease') or {}).get('slot'), {})
    return {'cycle_work': {k: cycle.get(k, []) for k in ('new_work', 'backlog_work')},
            'mode': 'draft_only', 'resume': ready, 'reconcile': reconcile,
            'waiting': waiting, 'terminal_events': delivered,
            'sources': sources, 'source_resume':source_resume,
            'source_waiting':source_waiting, 'global_blocked': False,
            'last_browser_resources': last_resources,
            'browser_inventory_must_be_refreshed': True,
            'note': 'One blocked event/source does not block independent work. CMS authentication, lease loss, corrupt state and exhausted browser capacity still stop dependent writes.'}


def resource_capacity(root, item):
    """Inventory is observational, never a claim that a denied tab was closed."""
    artifact = evidence_file(root, item['artifact'])
    pages = item['pages']
    if not isinstance(pages, list):
        raise ValueError('A fresh complete browser inventory is required.')
    identities = set()
    active = 0
    for page in pages:
        identity = (str(page['browser_id']), str(page['tab_id']))
        if identity in identities or type(page['owned']) is not bool:
            raise ValueError('Invalid or duplicate browser inventory identity.')
        identities.add(identity)
        if page.get('automation_used') or page['owned']:
            active += 1
        if page.get('quarantined'):
            if not page['owned']:
                raise ValueError('Never quarantine a user resource as owned.')
            evidence_file(root, page['ownership_evidence'])
            evidence_file(root, page['close_failure_evidence'])
    return {'pages': pages, 'inventory_evidence': artifact, 'used_pages': active,
            'remaining_capacity': max(0, 3-active),
            'can_open_one_work_tab': active < 3 and item.get('browser_available') is True,
            'process_cleanup_verified': False}


STAGE_DOCS = {
    'research': ['automation/RESEARCH.md'],
    'media': ['automation/MEDIA.md', 'docs/MEDIA_ALBUMS.md'],
    'prepared': ['automation/WRITING.md', 'automation/VOICE_REFERENCE.md'],
    'reviewed': ['automation/WRITING.md', 'automation/VOICE_REFERENCE.md'],
    'saved': ['automation/CMS.md'],
    'preview': ['automation/CMS.md', 'automation/BROWSER_RESOURCES.md'],
    'anonymous': ['automation/CMS.md'],
}


def compact_plan(plan):
    """No unchanged waiting items, full source evidence or historical receipts in prompts."""
    from collections import Counter
    work = plan.get('cycle_work', {})
    new_keys, old_keys = work.get('new_work', []), work.get('backlog_work', [])
    new_jobs = [j for j in plan['resume'] + plan['reconcile'] if j['event_key'] in new_keys]
    available = max(0, 3-len(old_keys))
    candidates = plan['reconcile'] + plan['resume']
    selected = [j for j in candidates if j['event_key'] in old_keys]
    selected += [j for j in candidates if j['event_key'] not in old_keys + new_keys][:available]
    reconcile = [j for j in selected if j in plan['reconcile']]
    jobs = [j for j in selected if j not in plan['reconcile']]
    for job in jobs + new_jobs:
        job['read'] = STAGE_DOCS.get(job['next_action'], ['automation/CMS.md'])
    for job in reconcile:
        job['read'] = ['automation/CMS.md']
    return {'ok': True, 'mode': 'draft_only', 'limits': {'new': 10, 'backlog': 3},
            'resume': jobs, 'reconcile': reconcile, 'new_in_progress': new_jobs,
            'remaining': {'new': max(0, 10-len(new_keys)), 'backlog': available},
            'deferred_ready': len(plan['resume']) + len(plan['reconcile']) - len(jobs) - len(reconcile) - len(new_jobs),
            'waiting_counts': dict(Counter(j['blocker'] for j in plan['waiting'])),
            'source_resume': plan['source_resume'], 'source_waiting': plan['source_waiting'],
            'next': 'scan; evaluate suitable new candidates up to remaining.new and process the listed continuation jobs',
            'read': ['automation/RESEARCH.md'],
            'browser_inventory_must_be_refreshed': True}
