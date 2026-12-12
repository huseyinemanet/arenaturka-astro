"""Durable, local-only recovery planning. Never performs browser or CMS writes."""
import hashlib
from datetime import datetime, timedelta
from pathlib import Path

STAGES = ('research', 'media', 'prepared', 'reviewed', 'saved', 'preview', 'anonymous')
# Upper bounds per run; a run may choose lower limits at start, never higher.
DEFAULT_LIMITS = {'new': 10, 'backlog': 3}
# Hourly run slots (Istanbul): 08:00, then 10:00-18:00. 09:00 is intentionally skipped.
SCHEDULE_HOURS = (8, 10, 11, 12, 13, 14, 15, 16, 17, 18)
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
        from newsroom_runtime import review_reason
        if review_reason(event, date) or (event.get('retry_after') and date < datetime.fromisoformat(event['retry_after'])):
            waiting.append({'event_key': key, 'blocker': 'human_action' if review_reason(event, date) else 'transient',
                            'retry_after': event.get('retry_after')})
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
    def continuation_priority(job):
        event = state['events'][job['event_key']]
        prepared = event.get('progress', {}).get('prepared')
        return (0 if prepared or event.get('waiting_for') == 'media' else 1,
                event.get('last_attempt_at', ''), event.get('first_seen_at', event.get('created_slot', '')))
    ready.sort(key=continuation_priority)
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
    # Scheduled hours today that never started (app closed or computer asleep).
    day = date.strftime('%Y-%m-%d')
    missed = [f'{hour:02d}:00' for hour in SCHEDULE_HOURS if hour < min(date.hour, 19)
              if f'{day}T{hour:02d}' not in state['cycles']]
    return {'cycle_work': {k: cycle.get(k, []) for k in ('new_work', 'backlog_work')},
            'limits': cycle.get('limits') or DEFAULT_LIMITS,
            'missed_slots_today': missed,
            'mode': 'published', 'resume': ready, 'reconcile': reconcile,
            'waiting': waiting, 'terminal_events': delivered,
            'sources': sources, 'source_resume':source_resume,
            'source_waiting':source_waiting, 'global_blocked': False,
            'last_browser_resources': last_resources,
            'browser_inventory_must_be_refreshed': True,
            'note': 'One blocked event/source does not block independent work. CMS authentication, lease loss, corrupt state and exhausted browser capacity still stop dependent writes.'}


ARCHIVE_AFTER = timedelta(days=30)
TERMINAL = ('draft', 'published', 'rejected')


def _merge_archive(path, records):
    """Keyed merge, so a retried archive after a failed state write never duplicates."""
    import json, os, tempfile
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    existing = json.loads(path.read_text()) if path.exists() else {}
    if not isinstance(existing, dict):
        raise ValueError(f'Invalid archive {path.name}; do not reset it.')
    existing.update(records)
    fd, temp = tempfile.mkstemp(dir=path.parent)
    try:
        with os.fdopen(fd, 'w') as out:
            json.dump(existing, out, ensure_ascii=False, indent=1)
            out.flush()
            os.fsync(out.fileno())
        os.replace(temp, path)
    finally:
        if os.path.exists(temp):
            os.unlink(temp)


def archive_old(state, root, date, keep_slot=None):
    """Move old terminal events and finished cycles out of the hot state file.

    Archives are written (and fsynced) before the caller rewrites state, so a crash
    can only leave a record in both places, never in neither. Archived event keys
    stay in state as tombstones so a key is never silently reopened."""
    cutoff = (date - ARCHIVE_AFTER).isoformat()
    events, cycles = {}, {}
    for key, event in state['events'].items():
        stamp = event.get('updated_at') or event.get('checked_at') or ''
        if event.get('status') in TERMINAL and stamp and stamp < cutoff:
            events.setdefault(stamp[:7], {})[key] = event
    for slot, cycle in state['cycles'].items():
        stamp = cycle.get('finished_at') or ''
        if slot != keep_slot and cycle.get('status') != 'running' and stamp and stamp < cutoff:
            cycles.setdefault(stamp[:7], {})[slot] = cycle
    archive = Path(root) / 'archive'
    for month, records in events.items():
        _merge_archive(archive / f'events-{month}.json', records)
    for month, records in cycles.items():
        _merge_archive(archive / f'cycles-{month}.json', records)
    tombstones = state.setdefault('archived_events', {})
    for records in events.values():
        for key, event in records.items():
            tombstones[key] = event['status']
            del state['events'][key]
    for records in cycles.values():
        for slot in records:
            del state['cycles'][slot]
    return {'events': sum(map(len, events.values())), 'cycles': sum(map(len, cycles.values()))}


RUNS_RETENTION = timedelta(days=30)


def _referenced_paths(value, found):
    if isinstance(value, dict):
        for item in value.values():
            _referenced_paths(item, found)
    elif isinstance(value, list):
        for item in value:
            _referenced_paths(item, found)
    elif isinstance(value, str) and '/runs/' in value:
        found.add(value)
    return found


def prune_runs(state, root, date, apply=False, retention=RUNS_RETENTION):
    """Delete per-run evidence older than the retention window.

    Every file still referenced from the live state (unfinished events, source
    evidence, browser inventories) and the active run's folder are kept."""
    runs = (Path(root) / 'runs').resolve()
    if not runs.is_dir():
        return {'apply': apply, 'files': 0, 'bytes': 0, 'kept_referenced': 0, 'folders_removed': 0}
    keep = {str(Path(p).resolve()) for p in _referenced_paths(state, set())}
    active = (state.get('lease') or {}).get('slot')
    cutoff = (date - retention).strftime('%Y-%m-%d')
    files = size = kept = removed = 0
    for folder in sorted(runs.iterdir()):
        if not folder.is_dir() or folder.is_symlink() or folder.name == active or folder.name[:10] >= cutoff:
            continue
        for path in sorted(folder.rglob('*'), reverse=True):
            if path.is_symlink() or path.is_file():
                if str(path.resolve()) in keep:
                    kept += 1
                    continue
                files += 1
                size += path.lstat().st_size
                if apply:
                    path.unlink()
            elif path.is_dir() and apply and not any(path.iterdir()):
                path.rmdir()
        if apply and not any(folder.iterdir()):
            folder.rmdir()
            removed += 1
    return {'apply': apply, 'cutoff': cutoff, 'files': files, 'bytes': size,
            'kept_referenced': kept, 'folders_removed': removed}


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
    limits = plan.get('limits') or DEFAULT_LIMITS
    new_jobs = [j for j in plan['resume'] + plan['reconcile'] if j['event_key'] in new_keys]
    available = max(0, limits['backlog']-len(old_keys))
    candidates = plan['reconcile'] + plan['resume']
    selected = [j for j in candidates if j['event_key'] in old_keys]
    selected += [j for j in candidates if j['event_key'] not in old_keys + new_keys][:available]
    reconcile = [j for j in selected if j in plan['reconcile']]
    jobs = [j for j in selected if j not in plan['reconcile']]
    for job in jobs + new_jobs:
        job['read'] = STAGE_DOCS.get(job['next_action'], ['automation/CMS.md'])
    for job in reconcile:
        job['read'] = ['automation/CMS.md']
    return {'ok': True, 'mode': 'published', 'limits': limits,
            'resume': jobs, 'reconcile': reconcile, 'new_in_progress': new_jobs,
            'remaining': {'new': max(0, limits['new']-len(new_keys)), 'backlog': available},
            'deferred_ready': len(plan['resume']) + len(plan['reconcile']) - len(jobs) - len(reconcile) - len(new_jobs),
            'waiting_counts': dict(Counter(j['blocker'] for j in plan['waiting'])),
            'source_resume': plan['source_resume'], 'source_waiting': plan['source_waiting'],
            'missed_slots_today': plan.get('missed_slots_today', []),
            'next': 'scan; evaluate suitable new candidates up to remaining.new and process the listed continuation jobs',
            'read': ['automation/RESEARCH.md'],
            'browser_inventory_must_be_refreshed': True}
