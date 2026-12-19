"""Private local HTML/JSON review and quality metrics. No CMS mutations."""
from collections import Counter,defaultdict
from datetime import datetime,timedelta,timezone
from html import escape
import hashlib
import json
from pathlib import Path
from urllib.parse import urlsplit

def link(url,label):
    parsed=urlsplit(str(url or ''))
    if parsed.scheme!='https' or parsed.username or parsed.password:return escape(str(label))
    return '<a rel="noreferrer noopener" href="'+escape(url,quote=True)+'">'+escape(str(label))+'</a>'

def saved_drafts(root,keys):
    result={}
    excluded=('read-','feed-','internal-','save-draft-','verify-','tags-','checkpoint-','media-','brief')
    for folder in (root/'runs').glob('*'):
        if not folder.is_dir():continue
        for path in folder.glob('*.json'):
            if path.name.startswith(excluded) or path.stat().st_size>256*1024:continue
            try:
                if not path.resolve().is_relative_to(root.resolve()):continue
                spec=json.loads(path.read_text())
                if not isinstance(spec,dict) or spec.get('event_key') not in keys or not isinstance(spec.get('draft'),dict):continue
                key=spec['event_key']
                if key in result and result[key]['mtime']>=path.stat().st_mtime:continue
                draft=spec['draft'];content=draft.get('content')
                if not isinstance(content,str):content=None
                if draft.get('content_file'):
                    body=Path(draft['content_file']).resolve()
                    if body.is_relative_to(root.resolve()) and body.is_file() and body.stat().st_size<=512*1024:content=body.read_text()
                result[key]={'title':draft.get('title') if isinstance(draft.get('title'),str) else None,'section':spec.get('section') if spec.get('section') in ('oyun','teknoloji','otomobil','eglence') else None,'content':content,'mtime':path.stat().st_mtime}
            except (ValueError,OSError,KeyError):continue
    return result

def source_metrics(state,root,now):
    """Editorial outcomes and transport health remain separate counters."""
    metrics=defaultdict(Counter)
    config=json.loads(Path(__file__).with_name('sources.json').read_text())
    names={urlsplit(s['url']).hostname.removeprefix('www.'):s['name'] for s in config['sources']}
    def source_name(url):
        host=urlsplit(url).hostname or 'unknown'
        return names.get(host.removeprefix('www.'),host)
    for folder in (root/'runs').glob('*'):
        if not folder.is_dir():continue
        try:
            if now-datetime.fromtimestamp(folder.stat().st_mtime,timezone.utc)>timedelta(days=7):continue
        except OSError:continue
        brief=folder/'brief.json'
        if brief.exists():
            try:
                data=json.loads(brief.read_text())
                for candidate in data.get('candidates',[]):
                    metrics[candidate['source']]['candidate_appearances']+=1
            except (ValueError,OSError,KeyError):pass
        for file in folder.glob('read-article-*.json'):
            try:
                data=json.loads(file.read_text());host=source_name(data['url'])
                metrics[host]['readable' if data.get('text') and not data.get('empty') else 'empty']+=1
                if data.get('reading_complete'):metrics[host]['fully_read']+=1
            except (ValueError,OSError,KeyError):pass
        for file in folder.glob('media-attempts-*.json'):
            try:
                for attempt in json.loads(file.read_text()):
                    host=source_name(attempt['source_url'])
                    metrics[host]['image_success' if attempt.get('ok') else 'image_failure']+=1
            except (ValueError,OSError,KeyError):pass
    for event in state['events'].values():
        if not event.get('source_url'):continue
        updated=event.get('updated_at')
        if updated:
            try:
                if now-datetime.fromisoformat(updated)>timedelta(days=7):continue
            except ValueError:continue
        host=source_name(event['source_url'])
        metrics[host][event['status']]+=1
        if event['status']=='rejected' and ('sitede var' in event.get('reason','').casefold() or event.get('duplicate_of')):
            metrics[host]['duplicate_rejected']+=1
        if event.get('claim_review_evidence'):metrics[host]['claim_reviewed']+=1
    return {name:dict(value) for name,value in metrics.items()}

def build_review(state,root,now=None):
    now=now or datetime.now(timezone.utc)
    from newsroom_runtime import review_reason
    cards=[]
    artifacts=saved_drafts(root,{k for k,e in state['events'].items() if e['status'] in ('pending','selected')})
    for key,event in state['events'].items():
        if event['status'] not in ('pending','selected','save_intent','publish_intent'):continue
        progress=event.get('progress',{})
        prepared=progress.get('prepared')
        content=None
        if prepared:
            path=Path(prepared.get('path','')).resolve()
            if path.is_relative_to(root.resolve()) and path.is_file():
                try:content=json.loads(path.read_text()).get('draft',{}).get('content')
                except (OSError,ValueError):pass
        artifact=artifacts.get(key,{})
        if not content:content=artifact.get('content')
        reason=event.get('last_error') or event.get('reason','')
        kind=str(review_reason(event,now) or event.get('blocker') or 'editorial_review')
        first=event.get('published_at') or event.get('first_seen_at') or event.get('created_slot','')[:13]
        try:
            stamp=datetime.fromisoformat(first)
            if stamp.tzinfo is None:stamp=stamp.replace(tzinfo=now.tzinfo)
            age=max(0,(now-stamp).total_seconds()/3600)
        except (ValueError,TypeError):age=None
        solution=('Resmi alternatif görseli inceleyin.' if 'görsel' in reason.casefold() or 'gorsel' in reason.casefold() or 'cover' in reason.casefold()
                  else 'Belirsiz kaydı CMS üzerinden doğrulayın.' if event['status'] in ('save_intent','publish_intent')
                  else 'Güncel asıl kaynak ve eksik bilgiyi inceleyin.')
        cards.append({'event_key':key,'title':event.get('title') or artifact.get('title') or key,'section':artifact.get('section') or event.get('section','unknown'),
                      'status':event['status'],'age_hours':age,'reason':reason,'issue':kind,'solution':solution,
                      'source_url':event.get('source_url'),'first_seen_at':event.get('published_at') or event.get('first_seen_at') or event.get('created_slot'),
                      'retry_after':event.get('retry_after'),'stages':list(progress),'prepared_text':content,
                      'editor':'https://arenaturka.com/admin/duzenle/'+str(event['cms_id']) if event.get('cms_id') else None})
    proposals=[]
    for path in (root/'review'/'proposals').glob('*.json'):
        try:proposals.append(json.loads(path.read_text()))
        except (OSError,ValueError):pass
    postchecks=[{'event_key':j['event_key'],'url':j['url'],'status':j['status'],'issues':j.get('issues',[]),
                 'resources':[{k:r.get(k) for k in ('url','status','http_status')} for r in j.get('resources',[])]}
                for j in state.get('postchecks',{}).values()]
    metrics=source_metrics(state,root,now)
    return {'version':1,'generated_at':now.isoformat(),'cards':cards,'postchecks':postchecks,
            'proposals':proposals,'source_metrics':metrics,
            'note':'Official identity, readability and image access do not establish factual accuracy or usage permission.'}

def render(data):
    labels={'pending':'Bekliyor','selected':'Hazırlanıyor','save_intent':'CMS sonucu belirsiz','publish_intent':'Yayın sonucu belirsiz',
            'unknown':'Bölümü belirtilmemiş','oyun':'Oyun','teknoloji':'Teknoloji','otomobil':'Otomobil','eglence':'Eğlence',
            'older_than_72_hours':'72 saati geçti','transient':'Geçici sorun','human_action':'İnceleme gerekiyor',
            'full_text_required':'Tam metin gerekiyor','editorial_review':'Editoryal inceleme','policy_blocked':'Erişim kısıtı'}
    def label(value):return labels.get(value,value)
    def date(value):
        if not value:return 'Yok'
        try:
            from zoneinfo import ZoneInfo
            stamp=datetime.fromisoformat(value[:13] if '-manual-' in value else value)
            if stamp.tzinfo is None:stamp=stamp.replace(tzinfo=ZoneInfo('Europe/Istanbul'))
            return stamp.astimezone(ZoneInfo('Europe/Istanbul')).strftime('%d.%m.%Y %H:%M')
        except ValueError:return value
    chunks=['<!doctype html><html lang="tr"><meta charset="utf-8"><title>ArenaTurka inceleme</title>',
            '<style>body{font:16px system-ui;max-width:1100px;margin:32px auto;padding:16px;background:#f6f7f8;color:#18212b}article{background:white;padding:20px;margin:12px 0;border:1px solid #ddd;border-radius:10px}pre{white-space:pre-wrap;overflow-wrap:anywhere}table{border-collapse:collapse;width:100%;background:white}th,td{padding:8px;border:1px solid #ddd;text-align:left}input,select{font:inherit;padding:8px;margin:4px}small{color:#555}</style>',
            '<h1>ArenaTurka inceleme</h1><p>'+escape(date(data['generated_at']))+'</p>',
            '<label>Ara <input id="search" type="search"></label><label>Bölüm <select id="section"><option value="">Tümü</option>']
    for section in sorted({c['section'] for c in data['cards']}):
        chunks.append('<option value="'+escape(section,quote=True)+'">'+escape(label(section))+'</option>')
    chunks.append('</select></label><label>Sorun <select id="issue"><option value="">Tümü</option>')
    for issue in sorted({c['issue'] for c in data['cards']}):chunks.append('<option value="'+escape(issue,quote=True)+'">'+escape(label(issue))+'</option>')
    chunks.append('</select></label><label>Durum <select id="status"><option value="">Tümü</option><option value="pending">Bekliyor</option><option value="selected">Hazırlanıyor</option><option value="save_intent">CMS sonucu belirsiz</option><option value="publish_intent">Yayın sonucu belirsiz</option></select></label><label>Yaş <select id="age"><option value="">Tümü</option><option value="recent">72 saat içinde</option><option value="old">72 saatten eski</option></select></label><label>Sıra <select id="sort"><option value="old">Önce eski</option><option value="new">Önce yeni</option></select></label><main id="cards">')
    for card in sorted(data['cards'],key=lambda c:c.get('first_seen_at') or ''):
        chunks.extend(['<article data-age="'+str(card['age_hours'] if card['age_hours'] is not None else -1)+'" data-status="'+escape(card['status'],quote=True)+'" data-section="'+escape(card['section'],quote=True)+'" data-issue="'+escape(card['issue'],quote=True)+'">',
                       '<h2>'+escape(card['title'])+'</h2><p>'+escape(label(card['section'])+' · '+label(card['status'])+' · '+date(card['first_seen_at']))+'</p>',
                       '<p>'+escape(card['reason'])+'</p><p>'+escape(card['solution'])+'</p><p>'+link(card['source_url'],'Kaynak')+' '+link(card['editor'],'CMS editörü')+'</p>',
                       '<small>'+escape('Aşamalar '+', '.join(card['stages'])+' | Sonraki deneme '+date(card['retry_after']))+'</small>'])
        if card['prepared_text']:chunks.append('<details><summary>Hazır metin</summary><pre>'+escape(card['prepared_text'])+'</pre></details>')
        chunks.append('</article>')
    chunks.append('</main><h2>Yayın sonrası kontrol</h2>')
    for item in data['postchecks']:
        chunks.append('<article>'+link(item['url'],item['event_key'])+'<p>'+escape(item['status'])+'</p><pre>'+escape(json.dumps(item['issues'],ensure_ascii=False))+'</pre></article>')
    if not data['postchecks']:chunks.append('<p>Henüz kontrol sonucu yok.</p>')
    chunks.append('<h2>Güncelleme önerileri</h2>')
    for item in data['proposals']:
        chunks.append('<article><h3>'+escape(item.get('title') or str(item['cms_id']))+'</h3><p>'+escape(item['status']+' · Yakalanan sürüm '+str(item['captured_version']))+'</p><p>'+escape(item['reason'])+'</p>'+link(item['editor'],'CMS editöründe incele'))
        for change in item['changes']:
            chunks.append('<details><summary>Paragraf değişikliği</summary><h4>Mevcut</h4><pre>'+escape(change['before'])+'</pre><h4>Önerilen</h4><pre>'+escape(change['after'])+'</pre></details>')
        chunks.append('</article>')
    if not data['proposals']:chunks.append('<p>Henüz değişiklik önerisi yok.</p>')
    chunks.append('<h2>Kaynak ölçümleri</h2><p>Okunabilirlik ve görsel erişimi, bilgi doğruluğundan ayrı ölçülür.</p><table><thead><tr><th>Kaynak</th><th>Okunabilen</th><th>Boş</th><th>Yayımlanan</th><th>Tekrar</th><th>Görsel başarılı / hatalı</th></tr></thead><tbody>')
    for name,values in sorted(data['source_metrics'].items()):
        chunks.append('<tr><td>'+escape(name)+'</td>'+''.join('<td>'+str(values.get(k,0))+'</td>' for k in ('readable','empty','published','duplicate_rejected'))+'<td>'+str(values.get('image_success',0))+' / '+str(values.get('image_failure',0))+'</td></tr>')
    chunks.append('</tbody></table><h2>Kalite pilotu</h2><pre>'+escape(json.dumps({k:v for k,v in data.get('pilot',{}).items() if k in ('started_at','due_at','ready_for_comparison','baseline','comparison','status')},ensure_ascii=False,indent=2))+'</pre>')
    chunks.append("""<script>
const cards=document.getElementById('cards'), nodes=Array.from(cards.children);
function filter(){const q=document.getElementById('search').value.toLocaleLowerCase('tr');
for(const n of nodes)n.hidden=!(n.textContent.toLocaleLowerCase('tr').includes(q)&&(!section.value||n.dataset.section===section.value)&&(!issue.value||n.dataset.issue===issue.value)&&(!statusFilter.value||n.dataset.status===statusFilter.value)&&(!age.value||(age.value==='old'?Number(n.dataset.age)>72:Number(n.dataset.age)>=0&&Number(n.dataset.age)<=72)));}
const section=document.getElementById('section'),issue=document.getElementById('issue'),statusFilter=document.getElementById('status'),age=document.getElementById('age');
for(const id of ['search','section','issue','status','age'])document.getElementById(id).addEventListener('input',filter);
document.getElementById('sort').addEventListener('change',e=>{for(const n of e.target.value==='new'?[...nodes].reverse():nodes)cards.append(n);});
</script></html>""")
    return ''.join(chunks)

def write_review(room,now=None):
    from newsroom_commands import write_private
    state=room.run('status')
    data=build_review(state,room.root,now)
    data['pilot']=update_quality_pilot(room,now)
    folder=room.root/'review'
    data=redact(data)
    write_private(folder/'index.json',data)
    target=folder/'index.html'
    import os,tempfile
    fd,name=tempfile.mkstemp(dir=folder)
    try:
        with os.fdopen(fd,'w') as stream:
            stream.write(render(data));stream.flush();os.fsync(stream.fileno())
        os.replace(name,target)
    finally:
        if os.path.exists(name):os.unlink(name)
    return {'ok':True,'html':str(target),'json':str(folder/'index.json'),'pending':len(data['cards'])}

def waiting_metrics(state,keys=None):
    events=[e for k,e in state['events'].items() if (keys is None or k in keys) and e['status'] in ('pending','selected','draft','published')]
    media=reading=0
    for event in events:
        if event['status'] not in ('pending','selected'):continue
        reason=(event.get('last_error','')+' '+event.get('reason','')).casefold()
        if any(x in reason for x in ('görsel','gorsel','kapak','cover','cdn')):media+=1
        if any(x in reason for x in ('boş','bos ','truncat','okunamad','empty','read-article')):reading+=1
    publications=[e for e in events if e['status']=='published' and (e.get('claim_review_evidence') or state['cycles'].get(e.get('published_slot',''),{}).get('quality_version')==1)]
    reviewed=sum(bool(e.get('claim_review_evidence')) for e in publications)
    checked=sum(e.get('postcheck_status') not in (None,'pending') for e in publications)
    return {'quality_publications':len(publications),'claim_review_coverage':reviewed/len(publications) if publications else None,
            'postcheck_result_coverage':checked/len(publications) if publications else None,
            'eligible':len(events),'media_waiting':media,'reading_waiting':reading,
            'media_wait_rate':media/len(events) if events else None,
            'reading_wait_rate':reading/len(events) if events else None}

def update_quality_pilot(room,now=None):
    from newsroom_commands import write_private
    now=now or datetime.now(timezone.utc)
    folder=room.root/'review'
    path=folder/'quality-pilot.json'
    state=room.run('status')
    if path.exists():
        try:pilot=json.loads(path.read_text())
        except (ValueError,OSError):
            return {'version':1,'status':'unavailable','reason':'invalid_pilot_record',
                    'ready_for_comparison':False,'source_ranking_active':False}
    else:
        baseline_keys=set()
        for key,event in state['events'].items():
            try:
                if now-timedelta(days=7)<=datetime.fromisoformat(event.get('updated_at',''))<=now:baseline_keys.add(key)
            except ValueError:pass
        pilot={'version':1,'started_at':now.isoformat(),'baseline':waiting_metrics(state,baseline_keys),'cohort':[]}
    try:
        if not isinstance(pilot,dict):raise ValueError('Invalid pilot')
        start=datetime.fromisoformat(pilot['started_at'])
        if start.tzinfo is None:raise ValueError('Pilot time needs timezone')
    except (ValueError,KeyError,TypeError):
        return {'version':1,'status':'unavailable','reason':'invalid_pilot_record',
                'ready_for_comparison':False,'source_ranking_active':False}
    end=start+timedelta(days=7)
    cohort=set(pilot['cohort'])
    for key,event in state['events'].items():
        try:
            if start<=datetime.fromisoformat(event.get('updated_at',''))<end:cohort.add(key)
        except ValueError:pass
    pilot['cohort']=sorted(cohort)
    pilot['due_at']=(end+timedelta(hours=24)).isoformat()
    pilot['ready_for_comparison']=now>=end+timedelta(hours=24)
    if pilot['ready_for_comparison'] and 'comparison' not in pilot:
        pilot['comparison']=waiting_metrics(state,cohort)
        pilot['compared_at']=now.isoformat()
    pilot['source_ranking_active']=now>=end
    write_private(path,pilot)
    return pilot

def ranking_metrics(root,now=None):
    now=now or datetime.now(timezone.utc)
    pilot=root/'review'/'quality-pilot.json'
    metrics=root/'review'/'index.json'
    if not pilot.exists() or not metrics.exists():return {}
    try:
        data=json.loads(pilot.read_text())
        if not isinstance(data, dict):return {}
        if now<datetime.fromisoformat(data['started_at'])+timedelta(days=7):return {}
        report=json.loads(metrics.read_text())
        if not isinstance(report, dict):return {}
        values=report.get('source_metrics',{})
    except (ValueError,OSError,KeyError,TypeError):return {}
    if not isinstance(values, dict):
        return {}
    scores = {}
    for name, entry in values.items():
        if not isinstance(entry, dict):
            continue
        # The review only stores counters that have been incremented.
        readable, empty = entry.get('readable', 0), entry.get('empty', 0)
        if any(type(count) is not int or count < 0 for count in (readable, empty)):
            continue
        total = readable + empty
        if total >= 3:
            scores[name] = readable / total
    return scores

def redact(value):
    if isinstance(value,dict):
        return {key:redact(item) for key,item in value.items() if key.casefold() not in ('csrf','cookie','authorization','token','password')}
    if isinstance(value,list):return [redact(item) for item in value]
    if isinstance(value,str):
        import re
        value=re.sub(r'arn_[a-f0-9]{64}','[redacted]',value,flags=re.I)
        value=re.sub(r'arena_(?:admin|member)=[a-f0-9]{64}','[redacted]',value,flags=re.I)
        value=re.sub(r'(?i)([?&](?:token|key|csrf|signature)=)[^&#\s]+',r'\1[redacted]',value)
        return value
    return value
