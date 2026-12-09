import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from newsroom_media import extract_images, check_media_review
from newsroom_commands import read_article


class MediaTests(unittest.TestCase):
    def test_gallery_lazy_srcset_caption_and_noise(self):
        html = '''<header><img src="/logo.jpg"></header><article><h1>News</h1>
        <figure><a href="/full.jpg"><img data-src="/lazy.jpg" src="data:image/gif,x" alt="Batman"></a><figcaption>Credit <b>Studio</b></figcaption></figure>
        <picture><source srcset="/small.jpg 400w, /large.jpg 1200w"><img src="/fallback.jpg"></picture>
        <aside><img src="/ad.jpg"></aside><div class="related-stories"><img src="/other.jpg"></div>
        <img src="javascript:alert(1)"><img width="1" height="1" src="/pixel.gif"></article>'''
        result = read_article('https://example.com/story', {'sources': []}, {}, get=lambda u: html.encode())
        images = result['media']['images']
        self.assertEqual(result['media']['scope'], 'article')
        self.assertEqual(images[0]['urls'], ['https://example.com/full.jpg', 'https://example.com/lazy.jpg'])
        self.assertEqual(images[0]['caption'], 'Credit Studio')
        self.assertEqual(images[1]['urls'][0], 'https://example.com/large.jpg')
        urls = str(images)
        for name in ('logo.jpg', 'ad.jpg', 'other.jpg', 'pixel.gif', 'javascript:'): self.assertNotIn(name, urls)

    def test_no_images_and_bound(self):
        self.assertEqual(extract_images('<p>Text</p>', 'https://x.com')['images'], [])
        result = extract_images(''.join(f'<img src="/{i}.jpg">' for i in range(65)), 'https://x.com')
        self.assertTrue(result['truncated']); self.assertEqual(len(result['images']), 60)

    def test_cloudinary_commas_and_relative_urls(self):
        result = extract_images('<img srcset="//res.cloudinary.com/a/image/upload/w_100,q_auto/a.jpg 100w, /big.jpg 900w">', 'https://x.com/news')
        self.assertIn('https://res.cloudinary.com/a/image/upload/w_100,q_auto/a.jpg', result['images'][0]['urls'])

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name); self.run = self.root/'runs'/'slot'; self.run.mkdir(parents=True)
        self.url = 'https://source.example/story'
        self.room = SimpleNamespace(root=self.root, run=lambda *a: {'lease': {'slot': 'slot'}, 'events': {'story': {'source_url': self.url}}})
        self.media = extract_images('<img src="/screen.jpg">', self.url)
        self.evidence = self.run/'read-article-test.json'
        self.evidence.write_text(json.dumps({'ok': True, 'url': self.url, 'media': self.media}))
        self.id = self.media['images'][0]['id']
        self.spec = {'event_key': 'story', 'draft': {'cover': 'https://cms.example/cover.jpg', 'content': '<p>Text</p>'}, 'media_review': {'sources': [{'evidence': str(self.evidence), 'decisions': {}}]}}

    def test_missing_review_or_decision_blocks(self):
        with self.assertRaisesRegex(ValueError, 'değerlendirilmemiş'): check_media_review(self.room, self.spec)
        del self.spec['media_review']
        with self.assertRaisesRegex(ValueError, 'media_review'): check_media_review(self.room, self.spec)

    def test_claimed_use_needs_import_and_body(self):
        self.spec['media_review']['sources'][0]['decisions'][self.id] = {'action': 'body'}
        with self.assertRaisesRegex(ValueError, 'eksik'): check_media_review(self.room, self.spec)
        (self.run/'save-draft-test-media-import.json').write_text(json.dumps({'source_url': 'https://source.example/screen.jpg', 'item': {'url': 'https://cms.example/screen.jpg'}}))
        with self.assertRaisesRegex(ValueError, 'eksik'): check_media_review(self.room, self.spec)
        self.spec['draft']['content'] += '<figure><img src="https://cms.example/screen.jpg" alt="Screen"></figure>'
        check_media_review(self.room, self.spec)

    def test_skip_requires_specific_reason(self):
        decision = {'action': 'skip', 'category': 'unrelated', 'reason': 'none'}
        self.spec['media_review']['sources'][0]['decisions'][self.id] = decision
        with self.assertRaises(ValueError): check_media_review(self.room, self.spec)
        decision['reason'] = 'Sidebar promotion for an unrelated game, not this news.'
        check_media_review(self.room, self.spec)

    def test_old_foreign_and_truncated_evidence_block(self):
        for media in ({}, {**self.media, 'truncated': True}):
            self.evidence.write_text(json.dumps({'ok': True, 'url': self.url, 'media': media}))
            with self.assertRaises(ValueError): check_media_review(self.room, self.spec)
        self.spec['media_review']['sources'][0]['evidence'] = '/tmp/not-this-run.json'
        with self.assertRaises(ValueError): check_media_review(self.room, self.spec)

    def test_wrong_source_cannot_claim_no_images(self):
        self.evidence.write_text(json.dumps({'ok': True, 'url': 'https://other.example', 'media': extract_images('', self.url)}))
        with self.assertRaisesRegex(ValueError, 'asıl kaynak'): check_media_review(self.room, self.spec)

class MediaCliTests(unittest.TestCase):
    def test_cli_blocks_before_creating_cms_client(self):
        from unittest.mock import patch, Mock
        import contextlib
        import io
        from newsroom_draft import main
        with tempfile.TemporaryDirectory() as tmp:
            event = Path(tmp)/'event.json'
            event.write_text(json.dumps({'event_key': 'story'}))
            with patch('newsroom.Newsroom') as room, patch('newsroom_draft.load_spec'), patch('newsroom_draft.CmsClient') as client, patch('newsroom_media.check_media_review', side_effect=ValueError('media review required')) as gate:
                with contextlib.redirect_stdout(io.StringIO()):
                    result = main(['save-draft', '--token', 'test', '--event', str(event)])
                self.assertEqual(result, 1)
                gate.assert_called_once()
                client.assert_not_called()

if __name__ == '__main__': unittest.main()
