"""Article extraction from public HTML and published structured article bodies."""
from html.parser import HTMLParser
from html import unescape
import json
import re
from urllib.parse import urlsplit

VOID = {'area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr'}
BLOCKED = {'nav','footer','header','aside','script','style','form','noscript','button','svg'}
BLOCKS = {'p','h1','h2','h3','h4','li','blockquote','td','br'}
ARTICLE_TYPES = {'Article','NewsArticle','BlogPosting','ReportageNewsArticle'}

def clean(text):
    return re.sub(r'\n\s*\n+', '\n', re.sub(r'[^\S\n]+',' ',unescape(text))).strip()

class ArticleParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.stack=[]; self.candidates=[]; self.fallback=[]; self.scripts=[]; self.script=None;self.steam_events=[];self.selected_html=None

    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if a.get('data-partnereventstore'):
            try:
                events=json.loads(a['data-partnereventstore'])
                if isinstance(events,list):self.steam_events.extend(x for x in events if isinstance(x,dict))
            except (ValueError,TypeError):pass
        if tag=='script' and a.get('type','').split(';')[0].strip()=='application/ld+json':
            self.script=[]
        blocked=tag in BLOCKED or a.get('aria-hidden')=='true' or 'hidden' in a
        marker=(a.get('class','')+' '+a.get('id','')).lower()
        rank=3 if a.get('itemprop')=='articleBody' or any(x in marker for x in ('habericerik','haber-icerik','habermetin','news-content','article-body')) else 2 if tag=='article' else 1 if tag=='main' else 0
        raw=self.get_starttag_text() or '<'+tag+'>'
        for parent in self.stack:
            if parent['rank']:parent['html'].append(raw)
        node={'tag':tag,'blocked':blocked,'rank':rank,'parts':[],'html':[raw]}
        if tag in BLOCKS:
            self._append('\n')
        if tag not in VOID:
            self.stack.append(node)
        elif tag=='br':
            self._append('\n')

    def handle_startendtag(self,tag,attrs):
        self.handle_starttag(tag,attrs)
        if tag not in VOID:self.handle_endtag(tag)

    def _append(self,text):
        if any(n['blocked'] for n in self.stack):return
        self.fallback.append(text)
        for node in self.stack:
            if node['rank']:node['parts'].append(text)

    def handle_data(self,data):
        from html import escape
        for node in self.stack:
            if node['rank']:node['html'].append(escape(data,quote=False))
        if self.script is not None:self.script.append(data)
        self._append(data)

    def handle_endtag(self,tag):
        for node in self.stack:
            if node['rank']:node['html'].append('</'+tag+'>')
        if tag=='script' and self.script is not None:
            self.scripts.append(''.join(self.script));self.script=None
        for i in range(len(self.stack)-1,-1,-1):
            if self.stack[i]['tag']==tag:
                for node in self.stack[i:]:
                    if node['rank']:self.candidates.append(node)
                del self.stack[i:]
                break
        if tag in BLOCKS:self._append('\n')

    def finish(self):
        self.candidates.extend(n for n in self.stack if n['rank'])
        choices=[(n['rank'],clean(''.join(n['parts'])),''.join(n['html'])) for n in self.candidates]
        choices=[x for x in choices if x[1]]
        if not choices:return ''
        chosen=max(choices,key=lambda x:(x[0],len(x[1])))
        self.selected_html=chosen[2]
        return chosen[1]

def articles(value):
    if isinstance(value,list):
        for node in value:yield from articles(node)
    elif isinstance(value,dict):
        types=value.get('@type',[])
        if isinstance(types,str):types=[types]
        if not isinstance(types,list):types=[]
        if set(t for t in types if isinstance(t,str))&ARTICLE_TYPES and isinstance(value.get('articleBody'),str):
            yield value
        if '@graph' in value:yield from articles(value['@graph'])

def extract_article(html,url,fallback):
    parser=ArticleParser();parser.feed(html);parser.close()
    text=parser.finish();method='html_article'
    identity={}
    for raw in parser.scripts:
        try:nodes=list(articles(json.loads(raw)))
        except (ValueError,TypeError):continue
        for node in nodes:
            identity_url=node.get('url') or node.get('mainEntityOfPage')
            if isinstance(identity_url,dict):identity_url=identity_url.get('@id')
            if identity_url:
                candidate=urlsplit(identity_url)
                actual=urlsplit(url)
                if (candidate.hostname,candidate.path.rstrip('/'))!=(actual.hostname,actual.path.rstrip('/')):continue
            elif len(nodes)>1:continue
            body=clean(re.sub('<[^>]+>',' ',node['articleBody']))
            if len(body)>len(text):
                text=body;method='jsonld_article'
                def name(value):
                    if isinstance(value,dict):return str(value.get('name',''))[:300]
                    if isinstance(value,list):return ', '.join(name(v) for v in value[:5])[:1000]
                    return str(value or '')[:300]
                identity={'publisher':name(node.get('publisher')),'author':name(node.get('author'))}
    media_html=parser.selected_html
    host=urlsplit(url).hostname or ''
    target=re.search(r'/news/(app|group)/(\d+)/view/(\d+)',urlsplit(url).path)
    if host=='store.steampowered.com' and target:
        for event in parser.steam_events:
            if str(event.get('gid'))!=target[3] or event.get('hidden') or not event.get('published'):continue
            if target[1]=='app' and str(event.get('appid'))!=target[2]:continue
            announcement=event.get('announcement_body') or {}
            if announcement.get('hidden'):continue
            body=announcement.get('body','')
            if not isinstance(body,str) or not body.strip():continue
            from html import escape
            body=escape(body)
            body=re.sub(r'\[img\](https://[^\[]+)\[/img\]',lambda m:'<img src="'+m[1]+'">',body,flags=re.I)
            body=re.sub(r'\[url=([^\]]+)\](.*?)\[/url\]',lambda m:'<a href="'+m[1]+'">'+m[2]+'</a>',body,flags=re.S|re.I)
            body=re.sub(r'\[/?(?:p|b|i|u|h[1-6]|list|olist|li|quote|previewyoutube)(?:=[^\]]*)?\]',' ',body,flags=re.I)
            media_html='<p>'+body.replace('\n','</p><p>')+'</p>'
            cleaner=ArticleParser();cleaner.feed('<article>'+media_html+'</article>')
            text=cleaner.finish();method='steam_public_announcement'
            identity={'app_id':event.get('appid'),'announcement_id':event['gid'],
                      'publisher_group':event.get('clan_steamid'),'official_status':'requires_publisher_verification'}
            break
    if not text:text=fallback;method='html_fallback'
    host=urlsplit(url).hostname or ''
    if host=='store.steampowered.com':
        match=re.search(r'/news/app/(\d+)(?:/view/(\d+))?',urlsplit(url).path)
        identity.update(app_id=identity.get('app_id',match[1] if match else None),announcement_id=identity.get('announcement_id',match[2] if match else None),
                        official_status='requires_publisher_verification')
    return {'text':text,'extraction_method':method,'source_identity':identity,'empty':not bool(text.strip()),'media_html':media_html}

def split_text(text,size=8000):
    return [text[i:i+size] for i in range(0,len(text),size)] or ['']
