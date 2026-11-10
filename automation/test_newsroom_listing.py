import unittest
import json
from pathlib import Path
import tempfile
from datetime import datetime, timedelta, timezone
from unittest.mock import Mock, patch
from urllib.error import HTTPError
from newsroom_commands import scan, discover
from newsroom import Newsroom
from newsroom_listing import xbox_listing

NOW = datetime(2026, 11, 11, tzinfo=timezone.utc)
SINCE = NOW-timedelta(days=7)
HOME = b'<link type="application/rss+xml" href="https://news.xbox.com/en-us/feed/"><a href="https://news.xbox.com/en-us/2026/11/10/new/">New</a>'
FEED = 'https://news.xbox.com/en-us/feed/'
SOURCE = {'name':'Xbox Wire', 'url':'https://news.xbox.com/', 'access':{'listing':'xbox_public_feed_pages'}}

def feed(day, slug):
    date = datetime(2026,11,day,tzinfo=timezone.utc).strftime('%a, %d %b %Y %H:%M:%S +0000')
    return f'<rss><channel><item><title>{slug}</title><link>https://news.xbox.com/en-us/2026/11/{day:02}/{slug}/</link><pubDate>{date}</pubDate></item></channel></rss>'.encode()

class ListingTests(unittest.TestCase):
    def test_discovery_persists_queue_and_evidence_before_source_watermark(self):
        for complete in (True, False):
            with self.subTest(complete=complete), tempfile.TemporaryDirectory() as folder:
                room=Newsroom(folder)
                token=room.run('manual-start',manual_reason='isolated test')['token']
                now=datetime.now(timezone.utc)
                item={'url':'https://news.xbox.com/new/', 'published_at':now.isoformat(),
                      'source':'Xbox Wire','fact_verified':False}
                source={'source':'Xbox Wire','status':'listing_verified' if complete else 'listing_incomplete',
                        'window_covered':complete,'covered_through':now.isoformat() if complete else None,
                        'reason':'test dated list','pages':[]}
                result={'seen_urls':{item['url']:now.isoformat()},'candidates':[item],'sources':[source]}
                with patch('newsroom_commands.scan',return_value=result):
                    discover(room,room.run('status'),token,now)
                saved=room.run('status')
                self.assertEqual(len(json.loads((room.root/'discovery.json').read_text())['queue']),1)
                if complete:
                    self.assertEqual(saved['sources']['Xbox Wire']['covered_through'],now.isoformat())
                    self.assertTrue(Path(saved['sources']['Xbox Wire']['evidence']['path']).is_file())
                else:
                    self.assertNotIn('Xbox Wire',saved.get('sources',{}))

    def getter(self):
        return Mock(side_effect=lambda url: {'https://news.xbox.com/':HOME,FEED:feed(10,'new'),FEED+'?paged=2':feed(3,'old')}[url])

    def test_overlap_pagination_and_fact_boundary(self):
        get=self.getter()
        state={'sources':{'Xbox Wire':{'covered_through':SINCE.isoformat()}}}
        result=scan({'sources':[SOURCE]},state,{},NOW,get)
        self.assertEqual(result['sources'][0]['status'],'listing_verified')
        self.assertEqual(len(result['sources'][0]['pages']),2)
        self.assertEqual(len(result['candidates']),1)
        self.assertFalse(result['candidates'][0]['fact_verified'])
        self.assertEqual(get.call_args_list[-1].args[0],FEED)

    def test_repeated_page_does_not_complete(self):
        get=Mock(side_effect=[HOME,feed(10,'new'),feed(10,'new')])
        with self.assertRaisesRegex(ValueError,'Repeated'):
            xbox_listing(SOURCE['url'],SINCE,NOW,get)

    def test_boundary_day_is_read_before_homepage_consistency_check(self):
        morning=feed(10,'morning').replace(b'00:00:00',b'08:00:00')
        latest=feed(10,'new').replace(b'00:00:00',b'20:00:00')
        home=HOME+b'<a href="https://news.xbox.com/en-us/2026/11/10/morning/">Morning</a>'
        get=Mock(side_effect=[home,latest,morning,feed(9,'older'),latest])
        result=xbox_listing(SOURCE['url'],NOW-timedelta(hours=12),NOW,get)
        self.assertTrue(result['window_covered'])
        self.assertEqual(len(result['pages']),3)
        self.assertEqual(len(result['items']),1)

    def test_snapshot_shift_does_not_complete(self):
        get=Mock(side_effect=[HOME,feed(10,'new'),feed(3,'old'),feed(10,'changed')])
        with self.assertRaisesRegex(ValueError,'changed during'):
            xbox_listing(SOURCE['url'],SINCE,NOW,get)

    def test_homepage_gap_does_not_complete(self):
        home=HOME+b'<a href="https://news.xbox.com/en-us/2026/11/09/missing/">Missing</a>'
        get=Mock(side_effect=[home,feed(10,'new'),feed(3,'old'),feed(10,'new')])
        with self.assertRaisesRegex(ValueError,'missing'):
            xbox_listing(SOURCE['url'],SINCE,NOW,get)

    def test_page_budget_keeps_candidates_without_watermark(self):
        result=xbox_listing(SOURCE['url'],SINCE,NOW,self.getter(),max_pages=1)
        self.assertFalse(result['window_covered'])
        self.assertIsNone(result['covered_through'])
        self.assertEqual(len(result['items']),1)

    def test_syndicated_link_is_evidence_not_an_automatic_cross_origin_fetch(self):
        other=feed(3,'old').replace(b'https://news.xbox.com/en-us/2026/11/03/old/',
                                 b'https://www.rockstargames.com/newswire/story')
        get=Mock(side_effect=[HOME,feed(10,'new'),other,feed(10,'new')])
        result=xbox_listing(SOURCE['url'],SINCE,NOW,get)
        self.assertTrue(result['window_covered'])
        self.assertTrue(result['pages'][1]['entries'][0]['external_link'])
        self.assertEqual(len(result['items']),1)
        self.assertTrue(all('news.xbox.com' in call.args[0] for call in get.call_args_list))

    def test_denied_page_never_switches_method(self):
        get=Mock(side_effect=[HOME,feed(10,'new'),HTTPError(FEED,403,'Forbidden',{},None)])
        result=scan({'sources':[SOURCE]},{'sources':{'Xbox Wire':{'covered_through':SINCE.isoformat()}}},{},NOW,get)
        self.assertEqual(result['sources'][0]['status'],'access_denied')
        self.assertEqual(get.call_count,3)
        self.assertEqual(result['candidates'],[])

    def test_invalid_dates_and_out_of_order_pages_fail_closed(self):
        for bad in [feed(3,'old').replace(b'Tue, 03 Nov 2026 00:00:00 +0000',b'invalid'),feed(11,'future')]:
            with self.assertRaises((ValueError,TypeError)):
                xbox_listing(SOURCE['url'],SINCE,NOW,Mock(side_effect=[HOME,feed(10,'new'),bad]))

if __name__=='__main__':unittest.main()
