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
    keys = set(cycle.get('new_work', []) + cycle.get('backlog_work', []) + cycle.get('verified_work', []) + cycle.get('observed_work', []))
    keys.update(key for key,event in state['events'].items() if event.get('created_slot') == slot)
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
                 and state['events'][key].get('url') in verified
                 and state['events'][key].get('published_slot', slot) == slot]
    waiting = [key for key in keys if key not in published and state['events'].get(key, {}).get('status') != 'rejected'
               and not (state['events'].get(key, {}).get('status') == 'published' and state['events'][key].get('published_slot',slot) != slot)]
    return {'slot': slot, 'status': cycle.get('status'), 'published': len(published), 'pending': len(waiting),
            'backlog_completed': len(set(published) & set(cycle.get('backlog_work', []))),
            'event_keys': sorted(published), 'outcome': cycle.get('outcome') or ('partial' if waiting else 'completed')}

def diagnostics(state, root, date):
    from newsroom_model import select_provider, provider_retry, providers_waiting
    return {'ok': True, 'models': {'next_provider':select_provider(state,date.timestamp()),
            'chatgpt_only':True, 'all_waiting':providers_waiting(state,date.timestamp()),
            'retry_after':{p:provider_retry(state,p) for p in ('claude','codex')}}, 'schedule': pending_slots(state, date),
            'review': [{'event_key': k, 'reason': reason} for k, e in state['events'].items()
                       if (reason := review_reason(e, date))],
            'cycles': [cycle_summary(state, root, k) for k in state['cycles'] if k.startswith(date.strftime('%Y-%m-%d'))],
            'event_counts': dict(Counter(e['status'] for e in state['events'].values()))}

def day_report(state, root, date):
    """Daily metrics from durable receipts, with unknowns explicit for older records."""
    day = date.strftime('%Y-%m-%d')
    scheduled = [day+f'T{hour:02}' for hour in SCHEDULE_HOURS]
    cycles = [cycle_summary(state,root,key) for key in state['cycles'] if key.startswith(day)]
    published = set(key for cycle in cycles for key in cycle['event_keys'])
    candidates, sources, durations, media = Counter(), {}, [], Counter()
    for slot, cycle in state['cycles'].items():
        if not slot.startswith(day):
            continue
        start, finish = cycle.get('started_at'), cycle.get('finished_at')
        if start and finish:
            durations.append(max(0,(datetime.fromisoformat(finish)-datetime.fromisoformat(start)).total_seconds()))
        folder = root/'runs'/slot
        brief = folder/'brief.json'
        if brief.exists():
            try:
                data=json.loads(brief.read_text())
                candidates.update(x.get('section','unknown') for x in data.get('candidates',[]))
                for kind in ('sources_needing_attention','sources_waiting','blocked_sources'):
                    for item in data.get(kind,[]):
                        sources[item['source']]=item
            except (ValueError,OSError):
                pass
        for path in folder.glob('media-attempts-*.json'):
            try:
                for item in json.loads(path.read_text()):
                    media['success' if item.get('ok') else item.get('failure_type') or 'failed']+=1
            except (ValueError,OSError):
                pass
    cms_published={key for slot,cycle in state['cycles'].items() if slot.startswith(day)
                   for key in cycle.get('new_work',[])+cycle.get('backlog_work',[])+cycle.get('verified_work',[])
                   if state['events'].get(key,{}).get('status')=='published'}
    completed=sum(state['cycles'].get(k,{}).get('status')=='completed' for k in scheduled)
    eligible={key for key in published if state['cycles'].get(state['events'][key].get('published_slot',''),{}).get('quality_version')==1}
    reviewed=sum(bool(state['events'][key].get('claim_review_evidence')) for key in eligible)
    quality={'eligible_publications':len(eligible),'claim_reviewed':reviewed,
             'claim_review_coverage':reviewed/len(eligible) if eligible else None,
             'postchecks':dict(Counter(job['status'] for job in state.get('postchecks',{}).values() if job['event_key'] in eligible))}
    model_attempts=[a for key,c in state['cycles'].items() if key.startswith(day) for a in c.get('model_attempts',[])]
    report={'model_attempts_by_provider':dict(Counter(a['provider'] for a in model_attempts)),
            'model_quota_by_provider':dict(Counter(a['provider'] for a in model_attempts if a.get('quota_retry_at'))),
            'quality':quality,'day':day,'planned':len(scheduled),'completed':completed,
            'missing':[k for k in scheduled if k not in state['cycles']],
            'recovered':sum((bool(state['cycles'].get(k,{}).get('attempts')) or state['cycles'].get(k,{}).get('trigger')=='catchup') and state['cycles'][k]['status']=='completed' for k in scheduled),
            'success_rate':completed/len(scheduled),
            'fully_completed':sum(c['status']=='completed' and c['outcome']!='partial' for c in cycles if c['slot'] in scheduled),
            'partial_count':sum(c['outcome']=='partial' for c in cycles if c['slot'] in scheduled),
            'published':len(published), 'published_without_public_proof':len(cms_published-published),
            'published_by_section':dict(Counter(state['events'][k].get('section','unknown') for k in published)),
            'evaluated_by_section':dict(candidates),'waiting_reasons':dict(Counter(e.get('last_error') or e.get('reason','unknown') for e in state['events'].values()
                if e['status'] in ('pending','selected') and str(e.get('updated_at','')).startswith(day))),
            'source_problems':list(sources.values()),'media_attempts':dict(media),
            'media_success_rate':media.get('success',0)/sum(media.values()) if media else None,
            'mean_duration_seconds':sum(durations)/len(durations) if durations else None,
            'model_failures':dict(Counter(c.get('model_result',{}).get('provider','claude')+'_quota' if c.get('model_result',{}).get('quota_retry_at') else c.get('model_result',{}).get('reason') or 'unknown'
                for k,c in state['cycles'].items() if k.startswith(day) and c.get('status') in ('failed','interrupted'))),
            'cycles':cycles}
    return report

def monitoring_report(state, root, date, started_at):
    """First ten normal slots and rolling seven-day baseline comparison."""
    started=datetime.fromisoformat(started_at)
    slots=[k for k,c in state['cycles'].items() if len(k)==13 and c.get('trigger')!='catchup' and c.get('started_at','')>=started_at
           and c.get('status')!='running']
    baseline=[day_report(state,root,started-timedelta(days=i)) for i in range(7,0,-1)]
    current=[day_report(state,root,started+timedelta(days=i)) for i in range(7)]
    maturity=(started+timedelta(days=6)).replace(hour=18,minute=0,second=0,microsecond=0)+timedelta(hours=24)
    elapsed=date >= maturity
    return {'started_at':started_at,'first_ten':[cycle_summary(state,root,k) for k in sorted(slots)[:10]],
            'first_ten_complete':len(slots)>=10,'seven_days_complete':elapsed, 'comparison_due_at':maturity.isoformat(),
            'baseline':baseline,'comparison':current if elapsed else None,
            'note':'Mac availability and external access failures remain visible in daily reports.'}

def notification(state, root, slot):
    summary=cycle_summary(state,root,slot)
    cycle=state['cycles'].get(slot,{})
    label=('Kısmen tamamlandı' if summary['pending'] or cycle.get('status')=='failed' and summary['published'] else
           'Başarısız' if cycle.get('status') in ('failed','interrupted') else
           'Yeni haber yok' if not summary['published'] else 'Tamamlandı')
    start,end=cycle.get('started_at'),cycle.get('finished_at')
    elapsed=int((datetime.fromisoformat(end)-datetime.fromisoformat(start)).total_seconds()) if start and end else 0
    return (f"{label}: {summary['published']} yayın doğrulandı, {summary['pending']} haber bekliyor, "
            f"{summary['backlog_completed']} eski haber tamamlandı. Süre {elapsed//60} dk {elapsed%60} sn.")
