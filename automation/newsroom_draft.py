#!/usr/bin/env python3
"""CMS save through /api/newsroom/drafts. Supports immediate publication or drafts.

save_intent is recorded before the write and the draft receipt only after a
verified re-read. A retry with the same event replays server-side by event_key.
"""
import argparse
from datetime import datetime, timezone
from zoneinfo import ZoneInfo
import time
from html.parser import HTMLParser
from urllib.parse import urlsplit, urljoin, unquote, parse_qsl
import hashlib
import json
import os
import re
from pathlib import Path
import sys
import urllib.error
import urllib.request

SITE = 'https://arenaturka.com'
ENDPOINT = '/api/newsroom/drafts'
MEDIA_ENDPOINT = '/api/newsroom/media'
TOKEN_ENDPOINT = '/api/newsroom/token'
UA = 'ArenaTurkaNewsroom/1.0 (+https://arenaturka.com/iletisim)'
SECTIONS = ('oyun', 'teknoloji', 'otomobil', 'eglence', 'rehber')
FIELDS = {'title', 'slug', 'content', 'excerpt', 'category_id', 'author_id', 'cover', 'tag_ids', 'new_tags', 'game_id', 'section'}
RESPONSE_LIMIT = 4 * 1024 * 1024


class Uncertain(Exception):
    """The write may or may not have committed; save_intent stays for reconciliation."""


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise urllib.error.HTTPError(req.full_url, code, 'Redirect refused', headers, fp)


TOKEN_RE = re.compile(r'arn_[0-9a-f]{64}')


def credential_header(credential):
    """A newsroom token travels as a Bearer header; a browser session as a Cookie."""
    return {'Authorization': 'Bearer ' + credential} if credential.startswith('arn_') else {'Cookie': credential}


class CmsClient:
    """Same-origin JSON client. The session comes from ARENATURKA_CMS_COOKIE only."""

    def __init__(self, cookie, base=SITE, opener=None):
        if not cookie or any(ord(c) < 32 or ord(c) == 127 for c in cookie):
            raise ValueError('cms_session_required: provide the existing CMS session in .editorial/cms-cookie or ARENATURKA_CMS_COOKIE')
        self.cookie, self.base = cookie, base
        self.opener = opener or urllib.request.build_opener(NoRedirect)

    def call(self, method, query='', payload=None, endpoint=ENDPOINT):
        headers = {'User-Agent': UA, 'Accept': 'application/json', **credential_header(self.cookie)}
        data = None
        if payload is not None:
            headers.update({'Origin': self.base, 'Content-Type': 'application/json'})
            data = json.dumps(payload, ensure_ascii=False).encode()
        req = urllib.request.Request(self.base + endpoint + query, data=data, headers=headers, method=method)
        try:
            response = self.opener.open(req, timeout=30)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            raw = response.read(RESPONSE_LIMIT + 1)
            status, kind = response.status, response.headers.get('Content-Type', '')
        if len(raw) > RESPONSE_LIMIT:
            raise ValueError('Response size limit exceeded')
        if 'application/json' not in kind:
            # Edge blocks and proxy errors are not application answers.
            return status, None
        return status, json.loads(raw)

    def get(self, **query):
        from urllib.parse import urlencode
        return self.call('GET', '?' + urlencode({k: v for k, v in query.items() if v is not None}))

    def post(self, payload):
        try:
            return self.call('POST', payload=payload)
        except (OSError, ValueError) as error:
            raise Uncertain(type(error).__name__) from error

    def import_media(self, payload):
        # Content-addressed on the server, so a retry after a lost answer is safe.
        return self.call('POST', payload=payload, endpoint=MEDIA_ENDPOINT)


def write_evidence(room, slot, key, name, data):
    digest = hashlib.sha256(key.encode()).hexdigest()[:12]
    path = room.root / 'runs' / slot / f'save-draft-{digest}-{name}.json'
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2))
    os.replace(tmp, path)
    return str(path)


# ASCII-folded Turkish (ı→i, ş→s, ğ→g, ö→o, ü→u, ç→c) that is not a valid word as written. The
# model once folded only the title and excerpt while the body was correct, so every field is checked.
FOLDED_WORDS = frozenset("""
acikladi aciklama aciklamasi aciklayan acilacak acildi acilis agir agirlikli alinacak aliyor anlasma
anlasmasi anlatiyor anlatti ayrica bagimsiz baglanti bakanligi basardi basari basarili baska basladi
baslangic baslayan baslik bitirdigini bolge bolgesi bolumu calisan calisanlari calisiyor calisma canli
cikacak cikan cikarma cikis cikti cipte cozum cozumleri cozunurluk cozunurlukte cukur cukurlari dagitildi
dagitim dagitima dogru dogrudan dogruladi dogrulandi dogum dokturdu dokuldu donem donemi doneminde donus
donusum dustu dusuk dusunce dusunuyor dusuyor gecmis gelisme gelismeler gelistirici gelistiriciler
gelistiricisi gorev gorunum gorus gosterge guclu guncelleme guncellendi gunler gunluk gunumuz gunun guvenli
guvenlik hacklendigi hayatini hayranlari hizi hizina icin iddiasi ilginc iliskisi islemci islemcisi isten
iyilestirme kalici karari kararini karsi karsilik kaydirma kisaca kisiler kucuk kullanici kullanicilar
kullanim kullanima kutuphane monitorler monitorlerde monitorlerinde monitoru ogrenci ogretmen oldugu
oldugundan oldugunu olduklari onceden onceki onemli onlem ozelligi ozellik ozellikle ozellikleri saldirganlar
saldiri saldirisi sendikalasma sikayet siniri sinirli sinirsiz sirket sirkete sirketi sirketin sonuclari
soyledi soyluyor sozcu sozlesme suc supheli surumu tanitim tanitti tasarim tasarimi tasarladi tasiyip tasiyor
turkce turkiye ucak ucretsiz ucuncu ugrasiyor uretici uretim urun urunler urunu ustelik uygulamasi uzerinde
uzerine yaklasik yaklasiyor yaklastiriyor yapilacak yapilan yapilmis yapimci yapimcilari yaratici yaraticilar
yaraticilari yasadi yasam yasinda yayimlandi yayinci yayinda yayinlandi yazilim yazilimi yildir yilin yillar
yillik yuksek yuzde yuzlerce zaaflarini
""".split())
FOLDED_SUFFIX = re.compile(
    r'[a-z]{3,}(?:lari|larin|larini|larina|ligi|ligini|liginin|dugu|dugunu|duklari|diklari|acagi|ecegi)')


def folded_turkish(text):
    """ASCII-folded Turkish words found in text (empty when none)."""
    found = []
    for word in re.findall(r'[A-Za-z]+', text):
        low = word.lower()
        if (low in FOLDED_WORDS or FOLDED_SUFFIX.fullmatch(low)) and low not in found:
            found.append(low)
    return found


def check_turkish(draft):
    """Mechanical writing guard: real Turkish letters, no circumflex vowels."""
    strip = lambda value: re.sub(r'<[^>]+>', ' ', str(value or ''))
    fields = {k: strip(draft.get(k)) for k in ('title', 'excerpt', 'content')}
    tags = ' '.join(str(t) for t in (draft.get('new_tags') or []))
    text = ' '.join(fields.values())
    if re.search('[âîûÂÎÛ]', text + ' ' + tags):
        raise ValueError('Circumflex letters are not allowed (use a, i, u).')
    if len(text.split()) >= 40 and not re.search('[çğıöşüÇĞİÖŞÜ]', text):
        raise ValueError('Turkish letters (ç, ğ, ı, ö, ş, ü, İ) are missing; rewrite the text in proper Turkish.')
    for name, value in {**fields, 'new_tags': tags}.items():
        folded = folded_turkish(value)
        if folded:
            raise ValueError('Turkish letters are missing in %s (ASCII-folded: %s); write the real letters '
                             '(ç, ğ, ı, ö, ş, ü, İ) in title, excerpt, content and tags.' % (name, ', '.join(folded[:8])))
    found = [label for label, pattern in BANNED_PHRASES if re.search(pattern, text, re.IGNORECASE)]
    if found:
        raise ValueError('Banned phrasing (HEADLESS.md Yazım): ' + ', '.join(found) + '. Rewrite those sentences.')


# House style bans checked mechanically so a model cannot forget them.
BANNED_PHRASES = (
    ('uzun çizgi (—)', '—'),
    ('ara söz çizgisi (" - " ya da " -söz-")', r'(?-i:(?:^|\s)[-–](?=\s*[a-zçğıöşü]))'),
    ('"anlamına gelmiyor/gelmez"', r'anlam[ıi]na gelm(iyor|ez|eyecek)'),
    ('"demek değil"', r'demek de[ğg]il'),
    ('"Soru/mesele X değil, Y" karşıtlığı', r'\b(?:soru|mesele|sorun|konu|amaç|hedef|fark|asıl)\b(?:(?!yaln[ıi]z|sadece|s[ıi]rf)[^.!?<]){0,160}?\bde[ğg]il,'),
)


def image_identity(value):
    """Normalize delivery variants, without treating unrelated filenames as equal."""
    url = urlsplit(urljoin(SITE, str(value or '').strip()))
    path = unquote(url.path)
    if url.hostname == 'res.cloudinary.com':
        # Arena CMS uses the source SHA-256 as the immutable asset name.
        match = re.search(r'/arenaturka/astro/([a-f0-9]{64})(?:\.[^/]+)?$', path)
        if match:
            return ('arena-asset', path.split('/')[1], match[1])
    transforms = {'w', 'h', 'width', 'height', 'q', 'quality', 'fit', 'crop', 'format', 'fm', 'dpr'}
    query = tuple(sorted((k, v) for k, v in parse_qsl(url.query) if k not in transforms))
    return (url.hostname, url.port, path, query)


def check_cover_body_images(draft):
    """Reject duplicate cover assets before any CMS request or save intent."""
    cover = draft.get('cover')
    if not cover:
        return
    expected = image_identity(cover)

    class BodyImages(HTMLParser):
        def handle_starttag(self, tag, attrs):
            attrs = dict(attrs)
            if tag not in ('img', 'source'):
                return
            urls = [attrs.get(k) for k in ('src', 'data-src') if attrs.get(k)]
            for key in ('srcset', 'data-srcset'):
                # Split on descriptors, not Cloudinary transformation commas.
                urls.extend(part.strip().rstrip(',') for part in re.split(
                    r'\s+\d+(?:\.\d+)?[wx]\s*,?\s*', attrs.get(key, '')) if part.strip())
            if any(image_identity(url) == expected for url in urls):
                raise ValueError('Kapak görseli yazı içinde tekrar kullanılamaz. '
                                 'Farklı ve ilgili görsel seç veya gövdedeki tekrarı kaldır; '
                                 'ardından save-draft komutunu yeniden çalıştır.')

    BodyImages().feed(str(draft.get('content') or ''))


def load_spec(room, spec):
    if not isinstance(spec, dict) or not isinstance(spec.get('event_key'), str) or not spec['event_key'].strip():
        raise ValueError('A stable event_key is required.')
    if not spec.get('reason'):
        raise ValueError('Record a specific editorial reason.')
    draft = dict(spec.get('draft') or {})
    wanted = draft.pop('status', spec.get('status', 'published'))
    if wanted not in ('draft', 'published') or spec.get('status', wanted) != wanted:
        raise ValueError('Only status "draft" or "published" is supported; scheduling is disabled.')
    if 'content_file' in draft:
        path = Path(draft.pop('content_file')).resolve()
        if not path.is_relative_to(room.root.resolve()) or not path.is_file():
            raise ValueError('content_file must be an existing private .editorial file.')
        draft['content'] = path.read_text()
    check_cover_body_images(draft)
    check_turkish(draft)
    unknown = set(draft) - FIELDS
    if unknown:
        raise ValueError('Unsupported draft fields: ' + ', '.join(sorted(unknown)))
    missing = [name for name in ('cover', 'category_id', 'author_id') if not draft.get(name)]
    if not (draft.get('tag_ids') or draft.get('new_tags')) and not spec.get('cms_id'):
        missing.append('tag_ids/new_tags')
    section = spec.get('section', 'oyun')
    if section not in SECTIONS:
        raise ValueError('Unsupported section: ' + str(section))
    if section == 'oyun' and not draft.get('game_id') and not spec.get('cms_id'):
        missing.append('game_id (oyun yoksa once /admin/oyunlar?yeni=1 ile ekle)')
    if missing:
        raise ValueError('Zorunlu alanlar bos: ' + ', '.join(missing))
    if not spec.get('cms_id') and 'href="https://arenaturka.com/' not in str(draft.get('content') or ''):
        raise ValueError('Haberde en az bir site ici baglanti olmali (ilgili haber, yoksa kategori ya da etiket sayfasi; HEADLESS.md Site ici linkleme).')
    draft['status'] = wanted
    if section != 'oyun':
        draft['section'] = section
    return spec['event_key'], draft


# Duplicate guard. A new draft may only be saved after the model has looked at every
# site article that shares a name with its title and said why it is a new event.
CONNECTORS = {'of', 'the', 'and', 'a', 'an', 'to', 'for', 'in', 'on', 'at', 'vs', '&', '+', '-', ':'}
MAX_QUERIES, MAX_CANDIDATES = 4, 12


def name_queries(title):
    """Proper-name runs from a headline (game, studio, platform names) used as site searches."""
    words = re.findall(r"[^\s:;,.!?()\[\]\"“”]+|[:;,.!?()\[\]\"“”]", title)
    runs, run = [], []
    for raw in words:
        if re.fullmatch(r"[:;,.!?()\[\]\"“”]", raw):
            if run:
                runs.append(run)
            run = []
            continue
        word = re.sub(r"['’].*$", '', raw)
        named = bool(word) and (word[0].isupper() or word[0].isdigit())
        if named or (run and word.lower() in CONNECTORS):
            run.append(word)
        else:
            if run:
                runs.append(run)
            run = []
    if run:
        runs.append(run)
    queries = []
    for run in runs:
        while run and run[-1].lower() in CONNECTORS:
            run.pop()
        # The first word of a Turkish headline is capitalised anyway; keep it only inside a run.
        # A long name run also searches its head ("Marvel Spider-Man 2 QSSR" -> "Marvel Spider-Man").
        for part in ([run, run[:2]] if len(run) >= 4 else [run]):
            text = ' '.join(part)
            if part and (len(part) > 1 or len(text) >= 4) and text.lower() not in (q.lower() for q in queries):
                queries.append(text)
    return sorted(queries, key=len, reverse=True)[:MAX_QUERIES]


def strip_category(title):
    # Site search titles carry the category label glued to the end (e.g. "...duyurduGTA 6").
    return re.sub(r'(?<=[a-zçğıöşü0-9)\]!?.])(?=[A-ZÇĞİÖŞÜ][^ ]*( [^ ]+){0,3}$)[A-ZÇĞİÖŞÜ].*$', '', title).strip() or title


def duplicate_candidates(title, search):
    found = {}
    for query in name_queries(title):
        result = search('internal-links', query)
        for item in (result or {}).get('items', []):
            if query.lower() in item['title'].lower() and item['url'] not in found:
                found[item['url']] = {'url': item['url'], 'title': strip_category(item['title']), 'matched': query}
    return list(found.values())[:MAX_CANDIDATES]


def check_duplicates(spec, draft, search):
    """Refuse a new draft until every same-name site article is reviewed as a different event."""
    candidates = duplicate_candidates(draft.get('title', ''), search)
    review = spec.get('duplicate_review') or {}
    if not isinstance(review, dict):
        raise ValueError('duplicate_review must map each candidate url to why this is a different event.')
    missing = [c for c in candidates if not str(review.get(c['url']) or '').strip()]
    if missing:
        return {'ok': False, 'status': 'duplicate_review_required', 'candidates': missing,
                'next': ('Open each candidate title. If any reports the same event, do NOT save: record this '
                         'event as rejected with reason "sitede var: URL". Otherwise resend save-draft with '
                         '"duplicate_review": {"URL": "neden farklı olay (yeni gelişme, farklı duyuru)"} for every candidate.')}
    return {'ok': True, 'candidates': candidates}


def save_draft(room, token, spec, client, now=None, search=None):
    stamp = now or datetime.now(timezone.utc)
    clock = None if now is None else now.timestamp()
    act = lambda action, event=None: room.run(action, token, event, now=clock)
    key, draft = load_spec(room, spec)
    prior_cms = spec.get('cms_id') or (room.run('status')['events'].get(key) or {}).get('cms_id')
    if not prior_cms:
        if search is None:
            from newsroom_commands import cms_search as search
        verdict = check_duplicates(spec, draft, search)
        if not verdict['ok']:
            act('renew')
            return verdict
        if verdict['candidates']:
            # Keep the model's reasoning so a human can audit why a same-name story was not a copy.
            slot_now = room.run('status')['lease']['slot']
            write_evidence(room, slot_now, key, 'duplicate-review',
                           {'title': draft.get('title'), 'candidates': verdict['candidates'],
                            'review': {c['url']: spec['duplicate_review'][c['url']] for c in verdict['candidates']}})
    act('renew')
    state = room.run('status')
    slot, prior = state['lease']['slot'], state['events'].get(key) or {}
    if prior.get('status') in ('published', 'publish_intent'):
        raise ValueError('Never change a published event from the draft automation.')
    cms_id = spec.get('cms_id', prior.get('cms_id'))
    # The version is the one this automation captured, never a fresh read.
    version = spec.get('version', prior.get('cms_version') if cms_id == prior.get('cms_id') else None)
    if cms_id and not version:
        raise ValueError('Updating a draft requires its captured version; review the current draft first.')
    status, found = client.get(event_key=key, id=cms_id)
    if status == 401:
        raise ValueError('cms_session_required: renew the CMS session/elevation at /admin/dogrula')
    if status != 200 or not isinstance(found, dict) or not found.get('csrf'):
        raise ValueError('CMS endpoint unavailable (HTTP %s); no write attempted' % status)
    if cms_id and found['draft']['status'] != 'draft':
        raise ValueError('CMS record %s is not a draft; no write attempted' % cms_id)
    if draft['status']=='published' and (spec.get('claim_review') or state['cycles'][slot].get('quality_version')==1):
        from newsroom_quality import persist_claim_review
        persist_claim_review(room,token,spec,draft,clock)
    from newsroom_recovery import prepared_checkpoints
    prepared_checkpoints(room, token, spec, draft, clock)
    payload = {**draft, 'event_key': key, **({'id': cms_id, 'version': version} if cms_id else {})}
    request_hash = hashlib.sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    reason = spec['reason']
    if not 8 <= datetime.fromtimestamp(clock if clock is not None else time.time(), ZoneInfo('Europe/Istanbul')).hour < 19:
        return {'ok': False, 'status': 'deferred', 'reason': 'Publication window closed'}
    if prior.get('status') != 'save_intent':
        act('record', {'event_key': key, 'status': 'save_intent', 'reason': reason,
                                   'save_request_sha256': request_hash, **({'cms_id': cms_id} if cms_id else {})})
    act('renew')
    try:
        status, body = client.post({**payload, 'csrf': found['csrf']})
    except Uncertain as error:
        return {'ok': False, 'status': 'uncertain', 'error': str(error),
                'next': 'Run the same save-draft again; the CMS replays it by event_key.'}
    if status in (200, 201) and isinstance(body, dict) and body.get('ok'):
        return verified_receipt(act, room, client, key, reason, slot, prior, body, request_hash, stamp, wanted=draft['status'])
    if not isinstance(body, dict) or status >= 500 or status == 429:
        return {'ok': False, 'status': 'uncertain', 'http_status': status,
                'next': 'Run the same save-draft again; the CMS replays it by event_key.'}
    if body.get('code') == 'already_created':
        return verified_receipt(act, room, client, key, reason, slot, prior, body, request_hash, stamp, wanted=draft['status'], changed=True)
    # A definite application rejection: nothing was written.
    evidence = write_evidence(room, slot, key, 'rejected', {'http_status': status, 'response': body, 'request_sha256': request_hash})
    act('record', {'event_key': key, 'status': 'pending', 'blocker': 'human_action',
                               'reason': 'CMS rejected draft save: ' + str(body.get('code')),
                               'reconciliation_evidence': evidence})
    return {'ok': False, 'status': 'rejected', 'http_status': status, 'code': body.get('code'),
            'message': body.get('message'), 'evidence': evidence}


def verified_receipt(act, room, client, key, reason, slot, prior, body, request_hash, stamp, wanted='draft', changed=False):
    identity = body.get('id')
    status, reread = client.get(event_key=key, id=identity)
    binding, draft = (reread or {}).get('binding') or {}, (reread or {}).get('draft') or {}
    verified = (status == 200 and isinstance(identity, int) and binding.get('id') == identity
                and draft.get('id') == identity and draft.get('status') == wanted
                and (changed or (binding.get('unchanged_since_write') and draft.get('version') == body.get('version'))))
    if not verified:
        return {'ok': False, 'status': 'uncertain', 'http_status': status, 'id': identity,
                'next': 'Re-read failed verification; reconcile in the CMS before any transition.'}
    reread = {k: v for k, v in reread.items() if k != 'csrf'}
    evidence = write_evidence(room, slot, key, 'receipt', {'request_sha256': request_hash, 'response': body, 'reread': reread})
    receipt = {'event_key': key, 'status': wanted, 'reason': reason, 'cms_id': identity, 'title': draft.get('title'),
               'cms_version': None if changed else draft['version'], 'cms_changed_after_write': changed,
               'section': draft.get('section','oyun'), 'preview_path': draft.get('preview'), 'verified_at': stamp.isoformat(),
               'verification_evidence': evidence, 'reconciliation_evidence': evidence}
    if wanted == 'published':
        receipt['url'] = 'https://arenaturka.com/' + str(draft.get('slug'))
    if prior.get('blocker') is not None:
        receipt.update(blocker=None, condition_change_evidence=evidence)
    act('record', receipt)
    if wanted=='published':
        from newsroom_postcheck import manifest
        act('queue-postcheck', {'event_key':key,'expected':manifest(draft)})
    act('renew')
    return {'ok': True, 'status': wanted, 'id': identity, 'version': receipt['cms_version'],
            'replayed': bool(body.get('replayed')), 'changed_after_write': changed,
            'preview_path': draft.get('preview'), 'evidence': evidence}


def private_file(path):
    info = path.lstat()
    if not path.is_file() or path.is_symlink() or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise ValueError(f'{path.name} must be a private regular file (chmod 600)')
    return path.read_text().strip()


def session_cookie(room, environ=os.environ, allow_token=True):
    """Credential for the CMS API.

    Preferred: the long-lived newsroom token (ARENATURKA_NEWSROOM_TOKEN or the private
    .editorial/newsroom-token). Fallback: a browser session from ARENATURKA_CMS_COOKIE or
    the private .editorial/cms-cookie."""
    token = environ.get('ARENATURKA_NEWSROOM_TOKEN') if allow_token else None
    token_file = room.root / 'newsroom-token'
    if allow_token and not token and token_file.exists():
        token = private_file(token_file)
    if token:
        if not TOKEN_RE.fullmatch(token):
            raise ValueError('newsroom-token must be one arn_ value of 64 hex characters')
        return token
    if environ.get('ARENATURKA_CMS_COOKIE'):
        return environ['ARENATURKA_CMS_COOKIE']
    path = room.root / 'cms-cookie'
    if not path.exists():
        return ''
    info = path.lstat()
    if not path.is_file() or path.is_symlink() or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise ValueError('cms-cookie must be a private regular file (chmod 600)')
    value = path.read_text().strip()
    name, _, token = value.partition('=')
    if name not in ('arena_member', 'arena_admin') or not re.fullmatch(r'[0-9a-f]{64}', token):
        raise ValueError('cms-cookie must hold one arena_member= or arena_admin= value of 64 hex characters')
    return value


def import_image_once(room, token, source_url, alt, client):
    """Import one publisher image into the media library; writes no post."""
    if not isinstance(alt, str) or not alt.strip():
        raise ValueError('A specific alt text is required.')
    room.run('renew', token)
    status, found = client.get()
    if status == 401:
        raise ValueError('cms_session_required: renew the CMS session/elevation at /admin/dogrula')
    if status != 200 or not isinstance(found, dict) or not found.get('csrf'):
        raise ValueError('CMS endpoint unavailable (HTTP %s); no import attempted' % status)
    status, body = client.import_media({'csrf': found['csrf'], 'source_url': source_url, 'alt': alt.strip()})
    room.run('renew', token)
    if status == 404 and not isinstance(body, dict):
        raise ValueError('Image import endpoint is not deployed; use the media library upload dialog.')
    if status not in (200, 201) or not isinstance(body, dict) or not body.get('ok'):
        code = body.get('code') if isinstance(body, dict) else None
        message = body.get('message') if isinstance(body, dict) else None
        # The publisher refused the server (hotlink/WAF). Never retry or work around it.
        if code == 'fetch_failed' and re.search(r'HTTP (401|403|451)\b', message or ''):
            code = 'source_denied'
        failure_type = ('source_denied' if code == 'source_denied' else
                        'timeout' if code == 'timeout' or status == 504 or 'tim' in (message or '').lower() else
                        'invalid_image' if code in ('not_image','too_large') else
                        'source_http' if 'HTTP ' in (message or '') else 'connection')
        slot = room.run('status')['lease']['slot']
        evidence = write_evidence(room, slot, source_url, 'media-failure',
                                  {'source_url': source_url, 'http_status': status, 'code': code,
                                   'message': message, 'failure_type': failure_type})
        return {'ok': False, 'http_status': status, 'code': code, 'message': message,
                'failure_type': failure_type, 'evidence': evidence,
                'next': {'source_denied': 'Do not retry this URL; use one official alternative or retain the event as pending with a transient blocker; never publish without a cover.',
                         'blocked_address': 'Choose another image.', 'not_image': 'Choose another image.'}.get(code,
                        'Do not retry more than once; otherwise retain the event as pending with a transient blocker; never publish without a cover.')}
    slot = room.run('status')['lease']['slot']
    item = body['item']
    evidence = write_evidence(room, slot, source_url, 'media-import',
                              {'source_url': source_url, 'fetched_url': body.get('source_url'), 'item': item,
                               'existing': body.get('existing'), 'http_status': status})
    return {'ok': True, 'media_id': item['id'], 'url': item['url'], 'existing': body.get('existing'), 'evidence': evidence}


def import_image(room, token, source_url, alt, client):
    from newsroom_commands import write_private
    import time
    room.run('renew', token)
    state = room.run('status')
    slot = state['lease']['slot']
    receipt_path = room.root/'runs'/slot/('save-draft-'+hashlib.sha256(source_url.encode()).hexdigest()[:12]+'-media-import.json')
    if receipt_path.exists():
        receipt = json.loads(receipt_path.read_text())
        item = receipt.get('item') or {}
        if receipt.get('source_url') == source_url and item.get('id') and item.get('url'):
            return {'ok':True, 'media_id':item['id'], 'url':item['url'], 'existing':True,
                    'evidence':str(receipt_path), 'cached':True}
    normalized = repr(image_identity(source_url))
    key = hashlib.sha256(normalized.encode()).hexdigest()[:16]
    attempt_path = room.root/'runs'/slot/('media-attempts-'+key+'.json')
    deny_path = room.root/'media-denials.json'
    denials = json.loads(deny_path.read_text()) if deny_path.exists() else {}
    denial = denials.get(normalized) or denials.get(source_url)
    if denial and denial['expires'] > time.time():
        return {'ok': False, 'code': 'source_denied', 'failure_type': 'source_denied',
                'message': 'Source already refused this image; use a verified official alternative.', 'cached': True}
    attempts = json.loads(attempt_path.read_text()) if attempt_path.exists() else []
    if len(attempts) >= 2:
        return {'ok': False, 'code': 'retry_exhausted', 'message': 'Two import attempts already recorded for this run.'}
    while len(attempts) < 2:
        result = import_image_once(room, token, source_url, alt, client)
        attempts.append({'at': datetime.now(timezone.utc).isoformat(), 'source_url': source_url,
                         'ok': result.get('ok'), 'code': result.get('code'), 'failure_type': result.get('failure_type'),
                         'http_status': result.get('http_status', 201 if result.get('ok') else None)})
        write_private(attempt_path, attempts)
        if result.get('ok'):
            return result
        if result.get('code') == 'source_denied':
            denials[normalized] = {'expires': time.time()+86400, 'reason': result.get('message')}
            write_private(deny_path, {u:d for u,d in denials.items() if d['expires'] > time.time()})
            return result
        if result.get('http_status') not in (429, 502, 503, 504) or result.get('code') in ('blocked_address','not_image','too_large'):
            return result
    return result


def manage_token(room, action, client):
    """Create, revoke or inspect the automation token with a human administrator session.

    The token file is written privately (0600, atomically) and the raw value is never printed."""
    status, found = client.call('GET', endpoint=TOKEN_ENDPOINT)
    if status == 401:
        raise ValueError('cms_session_required: a browser administrator session is needed (refresh .editorial/cms-cookie)')
    if status != 200 or not isinstance(found, dict) or not found.get('csrf'):
        if status == 404:
            raise ValueError('Token endpoint is not deployed yet.')
        raise ValueError('CMS token endpoint unavailable (HTTP %s)' % status)
    if action == 'status':
        return {'ok': True, **{k: found.get(k) for k in ('exists', 'created_at', 'expires_at', 'expired', 'lifetime_days')},
                'local_file': (room.root / 'newsroom-token').exists()}
    status, body = client.call('POST', payload={'csrf': found['csrf'], 'action': action}, endpoint=TOKEN_ENDPOINT)
    if status not in (200, 201) or not isinstance(body, dict) or not body.get('ok'):
        raise ValueError('Token %s refused (HTTP %s)' % (action, status))
    path = room.root / 'newsroom-token'
    if action == 'revoke':
        path.unlink(missing_ok=True)
        return {'ok': True, 'revoked': True}
    if not TOKEN_RE.fullmatch(body.get('token', '')):
        raise ValueError('The server returned an unexpected token format; nothing was stored.')
    tmp = path.with_suffix('.new')
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w') as out:
        out.write(body['token'] + '\n')
    os.replace(tmp, path)
    return {'ok': True, 'created': True, 'expires_at': body.get('expires_at'), 'file': str(path)}


def session_status(room, client_factory=CmsClient, environ=os.environ):
    """Read-only probe of the API session before any editorial work.

    ok: the draft endpoint answered as an authenticated admin.
    missing / invalid_file: no usable session was provided.
    expired: the application rejected the session (401/403 JSON).
    unreachable: network error or a non-application (edge) response."""
    try:
        cookie = session_cookie(room, environ)
    except ValueError as error:
        return {'status': 'invalid_file', 'detail': str(error)[:200]}
    if not cookie:
        return {'status': 'missing'}
    try:
        status, body = client_factory(cookie).get(event_key='session-probe')
    except (OSError, ValueError) as error:
        return {'status': 'unreachable', 'detail': type(error).__name__}
    if status == 200 and isinstance(body, dict) and body.get('ok') and body.get('csrf'):
        return {'status': 'ok'}
    if status in (401, 403) and isinstance(body, dict):
        return {'status': 'expired', 'http_status': status}
    return {'status': 'unreachable', 'http_status': status}


def main(argv=None):
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from newsroom import Newsroom
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['save-draft'])
    parser.add_argument('--token', required=True)
    parser.add_argument('--event', type=Path, required=True)
    args = parser.parse_args(argv)
    try:
        room = Newsroom()
        spec = json.loads(args.event.read_text())
        room.run('renew', args.token)
        load_spec(room, spec)
        from newsroom_media import check_media_review
        check_media_review(room, spec)
        if spec.get('status',spec.get('draft',{}).get('status','published'))=='published':
            from newsroom_quality import validate_claim_review,validate_media_usage
            _,checked_draft=load_spec(room,spec)
            validate_claim_review(room,spec,checked_draft)
            validate_media_usage(spec,checked_draft)
        result = save_draft(room, args.token, spec,
                            CmsClient(session_cookie(room)))
    except (OSError, ValueError, TypeError, KeyError) as error:
        result = {'ok': False, 'error': str(error), 'code':getattr(error,'code',None)}
        if 'room' in locals() and isinstance(locals().get('spec'),dict) and spec.get('event_key'):
            try:
                current=room.run('status')
                if (current.get('lease') or {}).get('token')==args.token:
                    message=str(error)
                    kind='media' if any(word in message.casefold() for word in ('görsel','cover','image','asset_usage')) else 'claim_review'
                    room.run('validation-error',args.token,{'event_key':spec['event_key'],'reason':message,'waiting_for':kind})
            except (OSError,ValueError,KeyError):
                pass
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result.get('ok') else 1


if __name__ == '__main__':
    raise SystemExit(main())
