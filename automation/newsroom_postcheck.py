"""Bounded, cookie-free post-publication checks. Never changes CMS content."""
from datetime import datetime, timezone, timedelta
from html.parser import HTMLParser
from html import unescape
import hashlib
import json
from pathlib import Path
import re
import urllib.request
import urllib.error
from urllib.parse import urlsplit, urljoin
from newsroom_quality import plain

def manifest(draft):
    content=draft.get('content','')
    parser=Page();parser.feed(content)
    return {'id':draft['id'],'version':draft.get('version'),'title':draft.get('title',''),
            'cover':draft.get('cover'),'game':draft.get('game'),
            'paragraphs':[plain(p)[:160] for p in re.findall(r'<p\b[^>]*>(.*?)</p>',content,re.S|re.I) if len(plain(p))>=20][:50],
            'images':parser.images,'links':parser.links}

class Page(HTMLParser):
    def __init__(self):
        super().__init__();self.images=[];self.links=[];self.titles=[];self.in_h1=False;self.text=[];self.caption=[];self.in_caption=False;self.figures=[];self.blocked=[]
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if tag in ('script','style','noscript'):self.blocked.append(tag)
        if tag=='figure':self.figures.append({'images':[],'caption':[]})
        if tag=='img':self.images.append({'url':a.get('src',''),'alt':a.get('alt',''),'hero':a.get('data-image-role')=='hero'})
        if tag=='img' and self.figures:self.figures[-1]['images'].append(len(self.images)-1)
        if tag=='a' and a.get('href'):self.links.append(a['href'])
        if tag=='h1':self.in_h1=True
        if tag=='figcaption':self.in_caption=True
    def handle_endtag(self,tag):
        if self.blocked and tag==self.blocked[-1]:self.blocked.pop()
        if tag=='figure' and self.figures:
            figure=self.figures.pop()
            for i in figure['images']:self.images[i]['caption']=''.join(figure['caption'])
        if tag=='h1':self.in_h1=False
        if tag=='figcaption':self.in_caption=False
    def handle_data(self,data):
        if self.blocked:return
        self.text.append(data)
        if self.in_h1:self.titles.append(data)
        if self.in_caption:
            self.caption.append(data)
            if self.figures:self.figures[-1]['caption'].append(data)

def trusted_hosts():
    base=Path(__file__).parent
    hosts={'arenaturka.com','res.cloudinary.com'}
    config=json.loads((base/'sources.json').read_text())
    hosts.update(urlsplit(s['url']).hostname for s in config['sources'])
    registry=json.loads((base/'source-registry.json').read_text())
    hosts.update(urlsplit(u).hostname for s in registry['publishers'] for u in s['pages'] if s['access_status']=='public_page')
    return hosts

def public_get(url,hosts=None):
    hosts=hosts or trusted_hosts()
    def allowed(value):
        p=urlsplit(value)
        if p.scheme!='https' or p.username or p.password or p.port not in (None,443) or p.hostname not in hosts:
            raise ValueError('Unreviewed public resource host')
    allowed(url)
    class Redirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self,req,fp,code,msg,headers,newurl):
            allowed(newurl)
            return super().redirect_request(req,fp,code,msg,headers,newurl)
    opener=urllib.request.build_opener(Redirect())
    try:
        response=opener.open(urllib.request.Request(url,headers={'User-Agent':'ArenaTurkaNewsroom/1.0 (+https://arenaturka.com/iletisim)'}),timeout=8)
    except urllib.error.HTTPError as error:response=error
    with response:
        kind=response.headers.get('Content-Type','')
        body=response.read(8192 if kind.startswith('image/') else 4*1024*1024+1)
        if len(body)>4*1024*1024:raise ValueError('Public response too large')
        return {'status':response.status,'type':kind,'body':body,'final_url':response.url}

def check_page(expected,page,url):
    if page['status']!=200 or 'text/html' not in page['type']:
        return ['public_page_unavailable']
    parser=Page();parser.feed(page['body'].decode('utf-8',errors='replace'))
    issues=[]
    if plain(''.join(parser.titles))!=plain(expected['title']):issues.append('title_mismatch')
    text=plain(' '.join(parser.text))
    if any(p not in text for p in expected['paragraphs']):issues.append('body_mismatch')
    from newsroom_draft import image_identity
    cover=expected.get('cover')
    if cover and not any(image_identity(i['url'])==image_identity(cover) and i['hero'] for i in parser.images):
        issues.append('cover_missing')
    for image in expected['images']:
        if not image['alt'].strip():issues.append('missing_alt')
        if not plain(image.get('caption','')):issues.append('missing_image_attribution')
        if not any(image_identity(i['url'])==image_identity(image['url']) and i['alt']==image['alt'] for i in parser.images):
            issues.append('body_image_missing')
        actual=[i for i in parser.images if image_identity(i['url'])==image_identity(image['url'])]
        if actual and any(plain(i.get('caption',''))!=plain(image.get('caption','')) for i in actual):
            issues.append('caption_mismatch')
        if cover and image_identity(image['url'])==image_identity(cover):issues.append('cover_repeated_in_body')
    if expected['images'] and not plain(''.join(parser.caption)):issues.append('missing_image_attribution')
    for link in expected['links']:
        if urljoin(url,link) not in {urljoin(url,value) for value in parser.links}:issues.append('body_link_missing')
    if expected.get('game') and not any('/oyun/' in u for u in expected['links']):issues.append('game_link_missing')
    return sorted(set(issues))

def process_jobs(room,client,get=public_get,budget=10,now=None,only_event=None):
    """At most ten resource requests and one page per pending job each tick."""
    from newsroom_commands import write_private
    now=now or datetime.now(timezone.utc)
    remaining=budget
    alerts=[]
    checked_jobs=0
    with room.locked(write=False) as state:
        jobs=json.loads(json.dumps(state.get('postchecks',{})))
    for key,job in sorted(jobs.items(),key=lambda item:item[1].get('checked_at','')):
        if only_event and job.get('event_key')!=only_event:continue
        if remaining<=0 or checked_jobs>=3:break
        if job.get('status') not in ('pending','incomplete'):continue
        if job.get('retry_after') and datetime.fromisoformat(job['retry_after'])>now:continue
        checked_jobs+=1
        result=dict(job)
        result['attempts']=result.get('attempts',0)+1
        expected=result['expected']
        try:
            status,body=client.get(id=expected['id'])
            current=(body or {}).get('draft') or {}
            if status!=200:
                raise ValueError('CMS read unavailable')
            if current.get('version')!=expected['version'] or current.get('status')!='published':
                result.update(status='changed',issues=['article_changed_after_capture'])
            else:
                if current.get('game')!=expected.get('game'):
                    result.setdefault('issues',[]).append('game_binding_mismatch')
                if not result.get('page_checked'):
                    response=get(result['url']);remaining-=1
                    result['issues']=sorted(set(result.get('issues',[])+check_page(expected,response,result['url'])))
                    result['page_checked']=True
                resources=result.get('resources')
                if resources is None:
                    resources=[]
                    urls=[expected.get('cover')]+[i['url'] for i in expected['images']]+expected['links']
                    for raw in urls:
                        if raw:
                            url=urljoin(result['url'],raw)
                            if url not in [r['url'] for r in resources]:
                                resources.append({'url':url,'image':raw==expected.get('cover') or any(i['url']==raw for i in expected['images']),'status':'pending'})
                    result['resources']=resources
                for resource in resources:
                    if remaining<=0:break
                    if resource['status']!='pending':continue
                    remaining-=1
                    resource['attempts']=resource.get('attempts',0)+1
                    try:
                        answer=get(resource['url'])
                        resource['status']='passed' if answer['status']==200 and (not resource['image'] or answer['type'].startswith('image/')) else 'issues'
                        resource['http_status']=answer['status']
                        if answer['status'] in (429,500,502,503,504) and resource['attempts']<3:
                            resource['status']='pending'
                    except ValueError:
                        resource['status']='unverified'
                    except OSError:
                        resource['status']='pending' if resource['attempts']<3 else 'unverified'
                finished=all(r['status']!='pending' for r in resources)
                if not finished:result['retry_after']=(now+timedelta(minutes=5)).isoformat()
                result['status']='incomplete' if not finished else 'issues' if result['issues'] or any(r['status']!='passed' for r in resources) else 'passed'
        except (OSError,ValueError,KeyError) as error:
            result.update(status='incomplete' if result['attempts']<3 else 'issues',last_error=type(error).__name__,retry_after=(now+timedelta(minutes=5)).isoformat())
        if result.get('status')=='issues' and not result.get('alert_dispatched_at'):
            alerts.append(result['url'])
            result['alert_dispatched_at']=now.isoformat()
        result['checked_at']=now.isoformat()
        with room.locked() as state:
            # Preserve any new job queued while the checks ran.
            if key in state.get('postchecks',{}):
                state['postchecks'][key]=result
                event=state['events'].get(result['event_key'])
                if event:event['postcheck_status']=result['status']
    return {'checked_resources':budget-remaining,'jobs':len(jobs),'checked_jobs':checked_jobs,'alerts':alerts}
