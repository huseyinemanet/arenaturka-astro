"""Evidence binding for editorial claim checks and read-only update proposals."""
from datetime import datetime, timezone
from html import unescape
import hashlib
import json
from pathlib import Path
import re

class QualityError(ValueError):
    code='claim_review_required'

def plain(value):
    return re.sub(r'\s+',' ',unescape(re.sub(r'<[^>]*>',' ',str(value)))).strip()

def draft_hash(draft):
    return hashlib.sha256(json.dumps(draft,sort_keys=True,ensure_ascii=False).encode()).hexdigest()

def validate_claim_review(room,spec,draft):
    review=spec.get('claim_review')
    if not isinstance(review,dict) or review.get('version')!=1:
        raise QualityError('claim_review version 1 is required before publication')
    if set(review.get('reviewed_fields',[]))!={'title','excerpt','content'} or review.get('critical_claims_complete') is not True:
        raise QualityError('Review title, excerpt and body and confirm critical-claim coverage')
    claims=review.get('claims')
    if not isinstance(claims,list) or not claims or len(claims)>50:
        raise QualityError('Provide 1-50 important claim checks')
    state=room.run('status')
    root=(room.root/'runs'/state['lease']['slot']).resolve()
    evidence_sources=set()
    for claim in claims:
        if not isinstance(claim,dict):raise QualityError('Invalid claim')
        if claim.get('verdict') not in ('confirmed','attributed'):
            raise QualityError('Unresolved important claim; revise or retain pending')
        if claim.get('category') not in ('date','price','platform','turkey_access','rumor','other'):
            raise QualityError('Unknown claim category')
        if claim['category']=='rumor' and claim['verdict']!='attributed':
            raise QualityError('Rumor must remain attributed and uncertain')
        field=claim.get('field')
        text=plain(claim.get('text',''))
        if field not in ('title','excerpt','content') or len(text)<8 or text not in plain(draft.get(field,'')):
            raise QualityError('Claim must match the final title, excerpt or body')
        if claim['verdict']=='attributed':
            attribution=plain(claim.get('attribution',''))
            if len(attribution)<3 or attribution not in plain(' '.join(str(draft.get(name,'')) for name in ('title','excerpt','content'))):
                raise QualityError('Attribution must appear in the final article')
        path=Path(claim.get('evidence','')).resolve()
        if not path.is_relative_to(root) or not path.is_file():
            raise QualityError('Use current-run article evidence')
        digest=hashlib.sha256(path.read_bytes()).hexdigest()
        if claim.get('evidence_sha256')!=digest:
            raise QualityError('Article evidence changed; reread and review')
        source=json.loads(path.read_text())
        if not source.get('ok') or source.get('empty') or source.get('media',{}).get('truncated'):
            raise QualityError('Source is empty or incomplete')
        if source.get('reading_complete') is not True:
            raise QualityError('Read every part of the article before reviewing')
        quote=plain(claim.get('quote',''))
        if not 12<=len(quote)<=500 or quote not in plain(source.get('text_full',source.get('text',''))):
            raise QualityError('Supporting passage must exist in the source')
        evidence_sources.add(source['url'])
    if len(evidence_sources)>2:
        raise QualityError('Use at most two article sources per story')
    return {'version':1,'event_key':spec['event_key'],'status':'passed',
            'draft_sha256':draft_hash(draft),'claim_review':review,
            'checked_at':datetime.now(timezone.utc).isoformat(),
            'scope':'Mechanical evidence binding. Editorial entailment remains a model judgement.'}

def persist_claim_review(room,token,spec,draft,now=None):
    from newsroom_commands import write_private
    validate_media_usage(spec,draft)
    proof=validate_claim_review(room,spec,draft)
    slot=room.run('status')['lease']['slot']
    path=room.root/'runs'/slot/('claim-review-'+draft_hash(draft)[:20]+'.json')
    write_private(path,proof)
    room.run('quality-proof',token,{'event_key':spec['event_key'],'artifact':str(path)},now=now)
    return str(path)

def update_proposal(room,spec,client):
    """Capture the current version, never POST an existing article."""
    from newsroom_commands import write_private
    identity=spec.get('cms_id')
    if not isinstance(identity,int) or identity<=0:raise ValueError('cms_id is required')
    status,body=client.get(id=identity)
    current=(body or {}).get('draft') or {}
    if status!=200 or current.get('id')!=identity or current.get('status')!='published':
        raise ValueError('Published CMS article unavailable')
    if not spec.get('reason') or not spec.get('changes'):
        raise ValueError('Provide reason and paragraph changes')
    changes=spec['changes']
    if not isinstance(changes,list) or len(changes)>20:raise ValueError('Invalid changes')
    for change in changes:
        if not isinstance(change,dict) or not change.get('before') or not change.get('after') or plain(change['before']) not in plain(current.get('content','')):
            raise ValueError('Every change must target a current paragraph')
    # The proposed final article is reviewed against current-run evidence too.
    draft={**current,'content':current['content']}
    for change in changes:
        if draft['content'].count(change['before']) != 1:
            raise ValueError('before must match exact current HTML')
        draft['content']=draft['content'].replace(change['before'],change['after'],1)
    validate_claim_review(room,{**spec,'event_key':'update-'+str(identity)},draft)
    record={'version':1,'cms_id':identity,'captured_version':current['version'],
            'title':current.get('title'),'editor':'https://arenaturka.com/admin/duzenle/'+str(identity),
            'captured_content_sha256':hashlib.sha256(current['content'].encode()).hexdigest(),
            'reason':spec['reason'],'changes':changes,'claim_review':spec['claim_review'],
            'checked_at':datetime.now(timezone.utc).isoformat(),'status':'proposed'}
    path=room.root/'review'/'proposals'/(str(identity)+'-'+hashlib.sha256(json.dumps(record,sort_keys=True).encode()).hexdigest()[:12]+'.json')
    write_private(path,record)
    return {'ok':True,'status':'proposal_only','evidence':str(path),'captured_version':current['version']}

def refresh_proposals(room,client,limit=2,now=None):
    from newsroom_commands import write_private
    now=now or datetime.now(timezone.utc)
    count=0
    proposals=[]
    for path in (room.root/'review'/'proposals').glob('*.json'):
        try:proposals.append((path,json.loads(path.read_text())))
        except (OSError,ValueError):continue
    for path,proposal in sorted(proposals,key=lambda item:item[1].get('last_checked_at','')):
        if count>=limit:break
        if proposal.get('status')=='stale':continue
        last=proposal.get('last_checked_at')
        if last and (now-datetime.fromisoformat(last)).total_seconds()<300:continue
        count+=1
        try:
            status,body=client.get(id=proposal['cms_id'])
            article=(body or {}).get('draft') or {}
            if status!=200:proposal['status']='unverified'
            elif article.get('version')!=proposal['captured_version'] or hashlib.sha256(article.get('content','').encode()).hexdigest()!=proposal['captured_content_sha256']:
                proposal['status']='stale'
            else:proposal['status']='proposed'
        except (OSError,ValueError):
            proposal['status']='unverified'
        proposal['last_checked_at']=now.isoformat()
        write_private(path,proposal)
    return count

def validate_media_usage(spec,draft):
    """Capture editorial usage decisions without inferring a licence from a host."""
    from newsroom_draft import image_identity
    from newsroom_postcheck import Page
    from urllib.parse import urlsplit
    review=spec.get('media_review') or {}
    usages=review.get('asset_usage')
    if not isinstance(usages,list):raise QualityError('media_review.asset_usage is required')
    covered=set()
    for usage in usages:
        if not isinstance(usage,dict) or usage.get('assessment')!='reviewed':
            raise QualityError('Every used asset needs an editorial usage assessment')
        url=urlsplit(usage.get('source_url',''))
        if url.scheme!='https' or not url.hostname or url.username or url.password:
            raise QualityError('Provide a public source page for each asset')
        if len(str(usage.get('credit','')).strip())<3 or len(str(usage.get('context','')).strip())<15:
            raise QualityError('Provide asset credit and its specific relationship to the story')
        covered.add(image_identity(usage.get('url','')))
    parser=Page();parser.feed(draft.get('content',''))
    used={image_identity(draft['cover'])}|{image_identity(i['url']) for i in parser.images}
    if not used.issubset(covered):raise QualityError('Usage assessment missing for cover or body image')
    return True
