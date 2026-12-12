"""Source image discovery and evidence-backed editorial media review."""
import hashlib
import json
import re
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit

VERSION = 1
VOID = {'img', 'source', 'meta', 'link', 'br', 'hr', 'input', 'wbr', 'area', 'base', 'embed', 'param', 'track', 'col'}
NOISE = re.compile(r'(?:^|[\s_-])(sidebar|related|recommendations?|advertisement|advert|ads|avatar|logo|social|newsletter|comments?|author-bio)(?:$|[\s_-])', re.I)


def web_url(base, value):
    url = urljoin(base, (value or '').strip())
    p = urlsplit(url)
    return url if p.scheme in ('http', 'https') and p.hostname and not p.username and not p.password else None


def srcset_urls(value):
    # Descriptor boundaries preserve commas in Cloudinary transformation URLs.
    return [s.strip().rstrip(',') for s in re.split(r'\s+\d+(?:\.\d+)?[wx]\s*,?\s*', value or '') if s.strip()]


class Images(HTMLParser):
    def __init__(self, base):
        super().__init__()
        self.base, self.stack, self.items = base, [], []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        blocked = tag in {'nav', 'aside', 'footer', 'header', 'script', 'style', 'form', 'noscript'} or bool(NOISE.search(a.get('class', '')+' '+a.get('id', '')))
        node = {'tag': tag, 'attrs': a, 'blocked': blocked, 'caption': []}
        if tag not in VOID:
            self.stack.append(node)
        if any(x['blocked'] for x in self.stack) or blocked:
            return
        if tag not in {'img', 'source'}:
            return
        if tag == 'source' and not any(x['tag'] == 'picture' for x in self.stack):
            return
        if any(a.get(k, '').isdigit() and int(a[k]) <= 2 for k in ('width', 'height')):
            return
        urls = []
        for k in ('data-src', 'data-lazy-src', 'data-original', 'src'):
            if a.get(k): urls.append(a[k])
        for k in ('data-srcset', 'srcset'):
            urls.extend(reversed(srcset_urls(a.get(k))))
        anchor = next((x['attrs'].get('href') for x in reversed(self.stack) if x['tag'] == 'a'), '')
        if re.search(r'\.(?:jpe?g|png|webp|avif)(?:\?|$)', anchor or '', re.I):
            urls.insert(0, anchor)
        urls = list(dict.fromkeys(u for v in urls if (u := web_url(self.base, v))))
        if not urls: return
        figure = next((x for x in reversed(self.stack) if x['tag'] == 'figure'), None)
        self.items.append({'urls': urls, 'alt': a.get('alt', '')[:400], 'scope': 'article' if any(x['tag']=='article' or x['attrs'].get('itemprop')=='articleBody' for x in self.stack) else 'main' if any(x['tag']=='main' for x in self.stack) else 'page', '_figure': figure})

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in VOID: self.handle_endtag(tag)

    def handle_endtag(self, tag):
        for i in range(len(self.stack)-1, -1, -1):
            if self.stack[i]['tag'] == tag:
                del self.stack[i:]
                break

    def handle_data(self, text):
        if any(x['tag']=='figcaption' for x in self.stack):
            figure = next((x for x in reversed(self.stack) if x['tag']=='figure'), None)
            if figure is not None: figure['caption'].append(text)


def extract_images(html, base):
    parser = Images(base)
    parser.feed(html)
    scope = next((s for s in ('article', 'main', 'page') if any(x['scope']==s for x in parser.items)), 'page')
    from newsroom_draft import image_identity
    items, aliases = [], {}
    for raw in parser.items:
        if raw['scope'] != scope:continue
        keys=[image_identity(url) for url in raw['urls']]
        group=next((aliases[key] for key in keys if key in aliases),None)
        figure=raw.pop('_figure')
        caption=' '.join(''.join(figure['caption']).split())[:600] if figure else ''
        if group is not None:
            group['urls']=list(dict.fromkeys(group['urls']+raw['urls']))
            if not group['alt']:group['alt']=raw['alt']
            if not group['caption']:group['caption']=caption
        else:
            raw['caption']=caption
            raw['id']=hashlib.sha256(repr(keys[0]).encode()).hexdigest()[:16]
            group=raw
            items.append(group)
        for key in keys:aliases[key]=group
    return {'version': VERSION, 'scope': scope, 'images': items[:60], 'truncated': len(items)>60}


def check_media_review(room, spec):
    """CLI publication gate: use current-run source and import receipts, never assertions alone."""
    from newsroom_draft import image_identity
    state = room.run('status')
    event = state['events'].get(spec.get('event_key'), {})
    root = (room.root/'runs'/state['lease']['slot']).resolve()
    review = spec.get('media_review') or {}
    if not isinstance(review, dict): raise ValueError('media_review nesne olmalı')
    sources = review.get('sources')
    if not isinstance(sources, list) or not sources:
        raise ValueError('media_review.sources gerekli: mevcut koşunun read-article kanıtlarını ve her görselin kararını belirt.')
    content = spec.get('draft', {}).get('content', '')
    if spec.get('draft', {}).get('content_file'):
        path = Path(spec['draft']['content_file']).resolve()
        if not path.is_relative_to(room.root.resolve()): raise ValueError('Geçersiz içerik yolu')
        content = path.read_text()
    body = Images('https://arenaturka.com'); body.feed(content)
    body_ids = {image_identity(u) for item in body.items for u in item['urls']}
    cover = image_identity(spec.get('draft', {}).get('cover', ''))
    imports = {}
    for path in root.glob('save-draft-*-media-import.json'):
        data = json.loads(path.read_text())
        if data.get('item', {}).get('url'):
            imports[data['source_url']] = image_identity(data['item']['url'])
    source_urls = set()
    for source in sources:
        if not isinstance(source, dict): raise ValueError('Geçersiz kaynak incelemesi')
        path = Path(source['evidence']).resolve()
        if not path.is_relative_to(root) or not path.is_file(): raise ValueError('Görsel kanıtı mevcut koşudan olmalı')
        data = json.loads(path.read_text()); media = data.get('media', {})
        if not data.get('ok') or media.get('version') != VERSION or media.get('truncated'):
            raise ValueError('Kaynağı güncel read-article ile yeniden oku; eksik görsel taramasıyla yayınlama.')
        source_urls.add(data['url'])
        decisions = source.get('decisions', {})
        if not isinstance(decisions, dict): raise ValueError('decisions nesne olmalı')
        for item in media['images']:
            decision = decisions.get(item['id'], {})
            if not isinstance(decision, dict): raise ValueError('Geçersiz görsel kararı')
            action = decision.get('action')
            if action in ('cover', 'body'):
                identities = {imports[u] for u in item['urls'] if u in imports}
                if not identities.intersection({cover} if action=='cover' else body_ids):
                    raise ValueError('Görsel içe aktarma kanıtı veya son HTML içinde eksik: '+item['id'])
            elif action == 'skip':
                if decision.get('category') not in {'unrelated', 'duplicate', 'rights_unclear', 'unverified', 'import_failed'} or len(str(decision.get('reason', '')).strip()) < 20:
                    raise ValueError('Atlanan görsel için somut kategori ve gerekçe gerekli: '+item['id'])
            else:
                raise ValueError('Kaynak görseli değerlendirilmemiş: '+item['id'])
    if not event.get('source_url') or event['source_url'] not in source_urls:
        raise ValueError('Olayın asıl kaynak haberi media_review içinde bulunmalı.')
