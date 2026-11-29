import json
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo
from unittest.mock import Mock
from newsroom import Newsroom
import newsroom_draft
from newsroom_draft import save_draft, CmsClient, Uncertain


class FakeCms:
    """Mimics the draft endpoint's event-key replay and captured-version contract."""

    def __init__(self, room):
        self.room, self.posts, self.bindings, self.calls = room, {}, {}, []
        self.fail_next_post = None
        self.reread_status = 'draft'

    def get(self, event_key=None, id=None):
        self.calls.append(('get', event_key, id))
        binding = self.bindings.get(event_key)
        body = {'ok': True, 'csrf': 'session-csrf'}
        if event_key is not None:
            body['binding'] = binding and {'id': binding['id'], 'exists': True, 'status': self.posts[binding['id']]['status'],
                                           'version': self.posts[binding['id']]['version'],
                                           'unchanged_since_write': binding['version'] == self.posts[binding['id']]['version']}
        if id is not None:
            post = self.posts[id]
            body['draft'] = {'id': id, 'status': post['status'] if id not in self.posts or self.reread_status == 'draft' else self.reread_status,
                             'version': post['version'], 'title': post['title'], 'preview': '/x?preview=1'}
        return 200, body

    def post(self, payload):
        state = self.room.run('status')
        self.calls.append(('post', state['events'][payload['event_key']]['status'], dict(payload)))
        assert payload['csrf'] == 'session-csrf' and payload.get('status', 'draft') in ('draft', 'published')
        if self.fail_next_post == 'network-after-commit':
            self.fail_next_post = None
            self._write(payload)
            raise Uncertain('TimeoutError')
        key, binding = payload['event_key'], self.bindings.get(payload['event_key'])
        if 'id' not in payload:
            if binding:
                return 200, {'ok': True, 'replayed': True, 'id': binding['id'], 'version': binding['version']}
            return 201, {'ok': True, 'replayed': False, **self._write(payload)}
        post = self.posts[payload['id']]
        if payload['version'] != post['version']:
            return 409, {'ok': False, 'code': 'conflict', 'message': 'changed'}
        return 200, {'ok': True, 'replayed': False, **self._write(payload)}

    def _write(self, payload):
        identity = payload.get('id') or len(self.posts) + 1
        version = self.posts.get(identity, {}).get('version', 0) + 1
        self.posts[identity] = {'title': payload['title'], 'status': payload.get('status', 'draft'), 'version': version}
        self.bindings[payload['event_key']] = {'id': identity, 'version': version}
        return {'id': identity, 'version': version, 'status': payload.get('status', 'draft')}


class SaveDraftTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.room = Newsroom(self.tmp.name)
        self.now = datetime(2026, 10, 31, 12, tzinfo=ZoneInfo('Europe/Istanbul'))
        started = self.room.run('start', now=self.now.timestamp())
        self.token = started['token']
        self.cms = FakeCms(self.room)
        body = Path(started['evidence_dir']) / 'body.html'
        body.write_text('<p>Metin <a href="https://arenaturka.com/kategori/donanim">Donanım</a></p>')
        self.spec = {'event_key': 'game:reveal', 'reason': 'Reviewed draft',
                     'draft': {'title': 'Taslak', 'content_file': str(body), 'category_id': 1, 'author_id': 1, 'tag_ids': [1], 'cover': '/media/aaaaaaaaaaaaaaaaaaaaaaaa.jpg', 'game_id': 1, 'status': 'draft'}}

    def save(self, spec=None):
        return save_draft(self.room, self.token, spec or self.spec, self.cms, now=self.now, search=lambda *a: {'items': []})

    def test_new_story_without_internal_link_is_refused(self):
        body = Path(self.spec['draft']['content_file'])
        body.write_text('<p>Metin <a href="https://example.com/x">Dış</a></p>')
        with self.assertRaisesRegex(ValueError, 'site ici baglanti'):
            self.save()

    def test_cover_duplicate_blocks_before_cms_request(self):
        body = Path(self.spec['draft']['content_file'])
        body.write_text('<p>Metin <a href="https://arenaturka.com/x">İlgili</a></p>'
                        '<img src="/media/aaaaaaaaaaaaaaaaaaaaaaaa.jpg?width=400">')
        with self.assertRaisesRegex(ValueError, 'Kapak görseli'):
            self.save()
        self.assertEqual(self.cms.calls, [])

    def event(self):
        return self.room.run('status')['events']['game:reveal']

    def test_records_intent_before_write_and_receipt_after_verified_reread(self):
        result = self.save()
        self.assertTrue(result['ok'])
        self.assertEqual(result['id'], 1)
        post = next(call for call in self.cms.calls if call[0] == 'post')
        self.assertEqual(post[1], 'save_intent')
        self.assertEqual(post[2]['content'], '<p>Metin <a href="https://arenaturka.com/kategori/donanim">Donanım</a></p>')
        self.assertEqual(self.cms.calls[-1], ('get', 'game:reveal', 1))
        event = self.event()
        self.assertEqual((event['status'], event['cms_id'], event['cms_version']), ('draft', 1, 1))
        evidence = json.loads(Path(event['verification_evidence']).read_text())
        self.assertNotIn('session-csrf', json.dumps(evidence))
        self.assertTrue(evidence['reread']['binding']['unchanged_since_write'])

    def test_uncertain_write_keeps_save_intent_and_retry_replays_by_event_key(self):
        self.cms.fail_next_post = 'network-after-commit'
        result = self.save()
        self.assertEqual(result['status'], 'uncertain')
        self.assertEqual(self.event()['status'], 'save_intent')
        with self.assertRaises(ValueError):
            self.room.run('complete', self.token, now=self.now.timestamp() + 1)
        retry = self.save()
        self.assertTrue(retry['ok'])
        self.assertTrue(retry['replayed'])
        self.assertEqual(len(self.cms.posts), 1)
        self.assertEqual(self.event()['status'], 'draft')
        self.assertTrue(self.event()['reconciliation_evidence'])

    def test_update_uses_captured_version_and_conflict_becomes_pending_without_write(self):
        self.save()
        self.cms.posts[1]['version'] = 5  # A human edited the draft afterwards.
        update = {**self.spec, 'draft': {**self.spec['draft'], 'title': 'Yeni'}}
        result = self.save(update)
        self.assertEqual((result['status'], result['code']), ('rejected', 'conflict'))
        self.assertEqual(self.cms.calls[-1][2]['version'], 1)
        self.assertEqual(self.cms.posts[1]['title'], 'Taslak')
        event = self.event()
        self.assertEqual((event['status'], event['blocker'], event['cms_id']), ('pending', 'human_action', 1))

    def test_unsupported_status_and_unknown_fields_are_refused_before_any_record(self):
        for spec in ({**self.spec, 'status': 'scheduled'},
                     {**self.spec, 'draft': {**self.spec['draft'], 'status': 'archived'}},
                     {**self.spec, 'draft': {**self.spec['draft'], 'publish_at': '2026-11-01T10:00'}}):
            with self.assertRaises(ValueError):
                self.save(spec)
        self.assertNotIn('game:reveal', self.room.run('status')['events'])
        self.assertEqual(self.cms.calls, [])

    def test_default_is_direct_publication(self):
        draft = {k: v for k, v in self.spec['draft'].items() if k != 'status'}
        result = self.save({**self.spec, 'draft': draft})
        self.assertEqual((result['ok'], result['status']), (True, 'published'))
        self.assertEqual([c[2]['status'] for c in self.cms.calls if c[0] == 'post'], ['published'])

    def test_missing_cover_tags_or_game_is_refused_before_any_record(self):
        for field in ('cover', 'tag_ids', 'game_id'):
            draft = {k: v for k, v in self.spec['draft'].items() if k != field}
            with self.assertRaises(ValueError):
                self.save({**self.spec, 'draft': draft})
        self.assertEqual(self.cms.calls, [])

    def test_game_not_required_outside_game_section(self):
        draft = {k: v for k, v in self.spec['draft'].items() if k != 'game_id'}
        result = self.save({**self.spec, 'section': 'teknoloji', 'draft': draft})
        self.assertTrue(result['ok'])
        with self.assertRaises(ValueError):
            self.save({**self.spec, 'section': 'bilinmeyen', 'draft': draft})

    def test_failed_reread_verification_leaves_uncertain_write(self):
        self.cms.reread_status = 'published'
        result = self.save()
        self.assertEqual(result['status'], 'uncertain')
        self.assertEqual(self.event()['status'], 'save_intent')

    def test_unavailable_endpoint_or_session_stops_before_save_intent(self):
        self.cms.get = lambda **query: (403, None)
        with self.assertRaisesRegex(ValueError, 'no write attempted'):
            self.save()
        self.assertNotIn('game:reveal', self.room.run('status')['events'])
        with self.assertRaisesRegex(ValueError, 'cms_session_required'):
            CmsClient('')
        with self.assertRaises(ValueError):
            CmsClient('arena_admin=x\r\nInjected: 1')

    def test_session_cookie_comes_from_environment_or_private_file_only(self):
        path = self.room.root / 'cms-cookie'
        self.assertEqual(newsroom_draft.session_cookie(self.room, {}), '')
        self.assertEqual(newsroom_draft.session_cookie(self.room, {'ARENATURKA_CMS_COOKIE': 'arena_member=env'}), 'arena_member=env')
        path.write_text('arena_member=' + 'a' * 64 + '\n')
        path.chmod(0o644)
        with self.assertRaisesRegex(ValueError, 'chmod 600'):
            newsroom_draft.session_cookie(self.room, {})
        path.chmod(0o600)
        self.assertEqual(newsroom_draft.session_cookie(self.room, {}), 'arena_member=' + 'a' * 64)
        path.write_text('arena_member=<!DOCTYPE html> copied page text')
        with self.assertRaisesRegex(ValueError, 'one arena_member'):
            newsroom_draft.session_cookie(self.room, {})

    def test_client_sends_same_origin_json_and_never_follows_redirects(self):
        seen = []

        class Response:
            status = 200
            headers = {'Content-Type': 'application/json'}
            def read(self, limit):
                return b'{"ok": true}'
            def __enter__(self):
                return self
            def __exit__(self, *args):
                return False

        class Opener:
            def open(self, request, timeout):
                seen.append(request)
                return Response()

        client = CmsClient('arena_admin=abc', opener=Opener())
        client.post({'event_key': 'k'})
        request = seen[0]
        self.assertEqual(request.full_url, 'https://arenaturka.com/api/newsroom/drafts')
        self.assertEqual(request.get_header('Origin'), 'https://arenaturka.com')
        self.assertEqual(request.get_header('Content-type'), 'application/json')
        self.assertIsInstance(newsroom_draft.NoRedirect(), newsroom_draft.urllib.request.HTTPRedirectHandler)


if __name__ == '__main__':
    unittest.main()


class SessionProbeTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.room = Newsroom(self.tmp.name)
        self.env = {'ARENATURKA_CMS_COOKIE': 'arena_admin=' + 'a' * 64}

    def probe(self, response=None, error=None, env=None):
        from newsroom_draft import session_status
        class Client:
            def __init__(self, cookie): self.cookie = cookie
            def get(self, **query):
                if error: raise error
                return response
        return session_status(self.room, Client, self.env if env is None else env)['status']

    def test_classifies_session_without_writing(self):
        self.assertEqual(self.probe((200, {'ok': True, 'csrf': 'x'})), 'ok')
        self.assertEqual(self.probe((401, {'ok': False, 'reauthenticate': True})), 'expired')
        self.assertEqual(self.probe((403, None)), 'unreachable')  # edge page, not the application
        self.assertEqual(self.probe(error=TimeoutError()), 'unreachable')
        self.assertEqual(self.probe(env={}), 'missing')
        self.assertFalse((self.room.root / 'state.json').exists())

    def test_brief_reports_session(self):
        from newsroom_commands import brief
        found = {'candidates': [], 'queued_total': 0, 'sources': []}
        plan = self.room.run('plan')
        self.assertEqual(brief(found, plan, {'status': 'expired'})['cms_session'], {'status': 'expired'})
        self.assertEqual(brief(found, plan)['cms_session'], {'status': 'not_checked'})


class ImportImageTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.room = Newsroom(self.tmp.name)
        self.token = self.room.run('manual-start', manual_reason='test import')['token']

    def client(self, status=201, body=None, get=(200, {'ok': True, 'csrf': 'c'})):
        calls = []
        class Client:
            def get(self, **query): return get
            def import_media(self, payload): calls.append(payload); return status, body
        return Client(), calls

    def test_import_records_evidence_and_sends_only_url_and_alt(self):
        from newsroom_draft import import_image
        item = {'id': 9, 'url': 'https://res.cloudinary.com/dr0lghkx2/image/upload/x.webp', 'alt': 'Kapak'}
        client, calls = self.client(body={'ok': True, 'existing': False, 'item': item, 'source_url': 'https://cdn.example.com/a.png'})
        result = import_image(self.room, self.token, 'https://cdn.example.com/a.png', ' Kapak ', client)
        self.assertEqual((result['ok'], result['media_id']), (True, 9))
        self.assertEqual(calls, [{'csrf': 'c', 'source_url': 'https://cdn.example.com/a.png', 'alt': 'Kapak'}])
        self.assertTrue(Path(result['evidence']).is_file())

    def test_refusals_and_missing_endpoint_are_reported(self):
        from newsroom_draft import import_image
        client, _ = self.client(400, {'ok': False, 'code': 'blocked_address', 'message': 'x'})
        self.assertEqual(import_image(self.room, self.token, 'https://10.0.0.1/a.png', 'Alt', client)['code'], 'blocked_address')
        client, _ = self.client(404, None)
        with self.assertRaisesRegex(ValueError, 'not deployed'):
            import_image(self.room, self.token, 'https://cdn.example.com/a.png', 'Alt', client)
        client, calls = self.client(get=(401, {'ok': False}))
        with self.assertRaisesRegex(ValueError, 'cms_session_required'):
            import_image(self.room, self.token, 'https://cdn.example.com/a.png', 'Alt', client)
        self.assertEqual(calls, [])
        with self.assertRaisesRegex(ValueError, 'alt'):
            import_image(self.room, self.token, 'https://cdn.example.com/a.png', ' ', client)


class WritingGuardTests(unittest.TestCase):
    def test_ascii_turkish_and_circumflex_are_refused(self):
        from newsroom_draft import check_turkish
        ascii_text = '<p>' + ' '.join(['Capcom yarismanin kazananini acikladi ve tasarim oyunda yer alacak'] * 6) + '</p>'
        with self.assertRaisesRegex(ValueError, 'Turkish letters'):
            check_turkish({'title': 'Mega Man', 'content': ascii_text})
        with self.assertRaisesRegex(ValueError, 'Circumflex'):
            check_turkish({'title': 'Resmî açıklama', 'content': '<p>Kısa</p>'})
        check_turkish({'title': 'Mega Man', 'content': ascii_text.replace('acikladi', 'açıkladı').replace('tasarim', 'tasarım')})
        # Folded title/excerpt/tags are refused even when the body has real Turkish letters.
        good = '<p>' + ' '.join(['Şirket yarışmanın kazananını açıkladı ve tasarım oyunda yer alacak'] * 6) + '</p>'
        for field, value in (('title', 'Tesla FSD v15 yayinda: cukur ve okul bolgesi'), ('excerpt', 'Tesla surumu dagitima acti.'),
                             ('title', 'Samsung Canli Bildirimler yenileniyor')):
            with self.assertRaisesRegex(ValueError, 'missing in ' + field):
                check_turkish({'title': 'Başlık', 'excerpt': 'Özet', 'content': good, field: value})
        with self.assertRaisesRegex(ValueError, 'new_tags'):
            check_turkish({'title': 'Başlık', 'content': good, 'new_tags': ['islemci', 'Yapay zeka sifirdan']})
        check_turkish({'title': 'Tesla FSD v15 yayında: çukur ve okul bölgesi', 'excerpt': 'Tesla sürümü dağıtıma açtı.',
                       'content': good, 'new_tags': ['işlemci']})
        check_turkish({'title': 'Oyuncular raflarda ve konsollarda yeni rekor', 'content': '<p>Bunlardan biri duyurdu; kaybetti.</p>'})
        check_turkish({'title': 'Kısa', 'content': '<p>Metin</p>'})
        for bad in ('Bu, başarı anlamına gelmiyor.', 'Bu bir ret demek değil.', 'Oyun — yeniden — geliyor.', 'Ganimet -her zamanki gibi- var.', 'Oyun - yeniden - geliyor.', 'Oyun – yeniden geliyor.',
                    'Soru "yapay zeka kaliteyi düşürür mü" değil, hangi hızda devreye gireceği.', 'Mesele fiyat değil, zamanlama.'):
            with self.assertRaisesRegex(ValueError, 'Banned phrasing'):
                check_turkish({'title': 'Başlık', 'content': '<p>' + bad + '</p>'})
        check_turkish({'title': 'Başlık', 'content': '<p>Mesele yalnızca fiyat değil, zamanlama da önemli. Oyun ücretsiz değil, ama indirimde.</p><p>Bu, konsolun uyumlu olduğu anlamına geliyor; 2020–2024 arası, 18-30 Kasım, Switch-2, -5 derece ve Cricket 26 – The Official Game.</p>'})

    def test_source_denial_is_classified_and_not_retried(self):
        from newsroom_draft import import_image
        tmp = tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        room = Newsroom(tmp.name); token = room.run('manual-start', manual_reason='t')['token']
        class Client:
            def get(self, **q): return 200, {'ok': True, 'csrf': 'c'}
            def import_media(self, p): return 502, {'ok': False, 'code': 'fetch_failed', 'message': 'Kaynak görsel alınamadı (HTTP 403).'}
        result = import_image(room, token, 'https://cdn.example.com/a.jpg', 'Alt', Client())
        self.assertEqual(result['code'], 'source_denied')
        self.assertIn('Do not retry', result['next'])


class TokenCredentialTests(unittest.TestCase):
    TOKEN = 'arn_' + 'a' * 64

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.room = Newsroom(self.tmp.name)

    def write(self, name, value, mode=0o600):
        path = self.room.root / name
        path.write_text(value)
        path.chmod(mode)

    def test_token_is_preferred_and_travels_as_bearer(self):
        from newsroom_draft import session_cookie, credential_header
        self.write('newsroom-token', self.TOKEN + '\n')
        self.write('cms-cookie', 'arena_member=' + 'b' * 64)
        self.assertEqual(session_cookie(self.room, {}), self.TOKEN)
        self.assertEqual(session_cookie(self.room, {}, allow_token=False), 'arena_member=' + 'b' * 64)
        self.assertEqual(session_cookie(self.room, {'ARENATURKA_NEWSROOM_TOKEN': 'arn_' + 'c' * 64}), 'arn_' + 'c' * 64)
        self.assertEqual(credential_header(self.TOKEN), {'Authorization': 'Bearer ' + self.TOKEN})
        self.assertEqual(credential_header('arena_member=x'), {'Cookie': 'arena_member=x'})

    def test_bad_or_world_readable_token_files_are_refused(self):
        from newsroom_draft import session_cookie
        self.write('newsroom-token', 'arn_short')
        with self.assertRaisesRegex(ValueError, 'arn_ value'):
            session_cookie(self.room, {})
        self.write('newsroom-token', self.TOKEN, 0o644)
        with self.assertRaisesRegex(ValueError, 'private'):
            session_cookie(self.room, {})

    def test_manage_token_writes_a_private_file_and_never_returns_the_value(self):
        from newsroom_draft import manage_token
        calls = []
        class Client:
            def call(self, method, query='', payload=None, endpoint=None):
                calls.append((method, payload))
                if method == 'GET':
                    return 200, {'ok': True, 'csrf': 'c', 'exists': False}
                return 201, {'ok': True, 'token': TokenCredentialTests.TOKEN, 'expires_at': 99}
        result = manage_token(self.room, 'create', Client())
        self.assertNotIn(self.TOKEN, json.dumps(result))
        path = self.room.root / 'newsroom-token'
        self.assertEqual(path.read_text().strip(), self.TOKEN)
        self.assertEqual(path.stat().st_mode & 0o777, 0o600)
        self.assertEqual(calls[1], ('POST', {'csrf': 'c', 'action': 'create'}))
        self.assertTrue(manage_token(self.room, 'revoke', Client())['revoked'])
        self.assertFalse(path.exists())

    def test_manage_token_needs_a_human_session_and_a_valid_answer(self):
        from newsroom_draft import manage_token
        class Expired:
            def call(self, *a, **k): return 401, {'ok': False}
        with self.assertRaisesRegex(ValueError, 'administrator session'):
            manage_token(self.room, 'create', Expired())
        class Bad:
            def call(self, method, query='', payload=None, endpoint=None):
                return (200, {'ok': True, 'csrf': 'c'}) if method == 'GET' else (201, {'ok': True, 'token': 'oops'})
        with self.assertRaisesRegex(ValueError, 'unexpected token'):
            manage_token(self.room, 'create', Bad())
        self.assertFalse((self.room.root / 'newsroom-token').exists())

    def test_verify_preview_with_token_judges_saved_draft_only(self):
        from newsroom_commands import verify_preview
        client = Mock(); get = Mock(side_effect=AssertionError('no page fetch'))
        client.get.return_value = (200, {'draft': {'status': 'draft', 'title': 'T', 'cover': 'https://x/y.webp', 'preview': '/t?preview=1',
                                                   'content': '<p>a</p><p>b</p><p>c <a href="https://arenaturka.com/kategori/donanim">d</a></p>'}})
        result = verify_preview(5, client, get, self.TOKEN)
        self.assertTrue(result['ok']); self.assertFalse(result['rendered'])


class DuplicateGuardTests(unittest.TestCase):
    def test_name_queries_follow_proper_names(self):
        from newsroom_draft import name_queries
        self.assertEqual(name_queries("Team Meat, Super Meat Boy'un yeniden yapımını duyurdu"), ['Super Meat Boy', 'Team Meat'])
        self.assertIn('League of Legends', name_queries('Riot, League of Legends için New Dawn yenilemesini duyurdu'))
        self.assertIn('Marvel Spider-Man', name_queries("Marvel's Spider-Man 2'ye QSSR geldi: PS5'te netlik artıyor"))

    def test_every_same_name_article_needs_a_review(self):
        from newsroom_draft import check_duplicates
        site = {'items': [{'url': 'https://arenaturka.com/eski', 'title': 'Super Meat Boy Again+ duyurulduOyun Haberleri'},
                          {'url': 'https://arenaturka.com/alakasiz', 'title': 'Shrek 2 Remastered geliyor'}]}
        search = lambda action, q: site
        draft = {'title': "Team Meat, Super Meat Boy'un yeniden yapımını duyurdu"}
        refused = check_duplicates({}, draft, search)
        self.assertEqual(refused['status'], 'duplicate_review_required')
        self.assertEqual([c['url'] for c in refused['candidates']], ['https://arenaturka.com/eski'])
        self.assertEqual(refused['candidates'][0]['title'], 'Super Meat Boy Again+ duyuruldu')
        self.assertFalse(check_duplicates({'duplicate_review': {'https://arenaturka.com/eski': ' '}}, draft, search)['ok'])
        self.assertTrue(check_duplicates({'duplicate_review': {'https://arenaturka.com/eski': 'eski haber duyuru, bu çıkış tarihi'}}, draft, search)['ok'])


class CoverBodyImageTests(unittest.TestCase):
    def test_delivery_variants_and_picture_sources_are_duplicates(self):
        asset = 'a' * 64
        cover = f'https://res.cloudinary.com/demo/image/upload/v1/arenaturka/astro/{asset}.jpg'
        variant = f'https://res.cloudinary.com/demo/image/upload/c_fill,w_640,f_webp/v2/arenaturka/astro/{asset}.webp'
        for body in [f'<img src="{cover}">', f'<IMG SRC="{variant}" />',
                     f'<img data-src="{variant}">',
                     f'<picture><source srcset="{variant} 640w, /other.jpg 1280w"></picture>']:
            with self.subTest(body=body), self.assertRaisesRegex(ValueError, 'Kapak görseli'):
                newsroom_draft.check_cover_body_images({'cover': cover, 'content': body})

    def test_distinct_image_and_source_attribution_are_allowed(self):
        for body in ['', '<img src="/other.jpg">', '<a href="/cover.jpg">Kaynak</a>']:
            newsroom_draft.check_cover_body_images({'cover': '/cover.jpg', 'content': body})

    def test_same_filename_on_other_host_is_not_duplicate(self):
        newsroom_draft.check_cover_body_images({'cover': 'https://one.test/photo.jpg',
                                               'content': '<img src="https://two.test/photo.jpg">'})

    def test_query_asset_identifiers_are_preserved(self):
        newsroom_draft.check_cover_body_images({'cover': 'https://one.test/image?id=1',
                                               'content': '<img src="https://one.test/image?id=2">'})
