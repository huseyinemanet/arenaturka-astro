import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import Mock
from datetime import datetime,timedelta
from zoneinfo import ZoneInfo
from newsroom import Newsroom
from newsroom_model import quota_retry, run_model
from newsroom_feeds import feed_pages
from newsroom_commands import parse_feed, scan
from newsroom_recovery import reconcile
from newsroom_runtime import day_report, monitoring_report
from newsroom_selection import group

DATE=datetime(2026,12,12,11,tzinfo=ZoneInfo('Europe/Istanbul'))

def feed(title, day, next_url=''):
    link='<atom:link rel="next" href="'+next_url+'"/>' if next_url else ''
    return ('<rss xmlns:atom="http://www.w3.org/2005/Atom"><channel>'+link+
            '<item><title>'+title+'</title><link>https://publisher.example/'+title+'</link><pubDate>'+
            day.isoformat()+'</pubDate></item></channel></rss>').encode()

class CompletionTests(unittest.TestCase):
    def test_quota_reset_uses_istanbul_and_fallback(self):
        self.assertEqual(datetime.fromtimestamp(quota_retry({'api_error_status':429,'result':'resets 5:40pm (Europe/Istanbul)'},DATE),DATE.tzinfo).hour,17)
        self.assertEqual(quota_retry({'api_error_status':429},DATE),(DATE+timedelta(minutes=30)).timestamp())
        self.assertIsNone(quota_retry({'result':'done'},DATE))
        self.assertEqual(datetime.fromtimestamp(quota_retry({'result':"You've hit your session limit · resets 9am"},DATE),DATE.tzinfo).day,13)

    def test_bounded_advertised_pagination_and_article_origin(self):
        get=Mock(side_effect=[feed('new',DATE,'https://feeds.example/2'),feed('old',DATE-timedelta(days=3))])
        items,stats=feed_pages('https://feeds.example/1','https://publisher.example/',DATE-timedelta(days=2),DATE,get,parse_feed)
        self.assertEqual(len(items),1)
        self.assertEqual(stats['pages'],2)
        self.assertLess(stats['oldest'],DATE-timedelta(days=2))
        get=Mock(return_value=feed('new',DATE,'https://evil.example/2'))
        _,stats=feed_pages('https://feeds.example/1','https://publisher.example/',DATE-timedelta(days=2),DATE,get,parse_feed)
        self.assertEqual(get.call_count,1)

    def test_duplicate_candidates_keep_sources_and_different_versions(self):
        a={'title':'Microsoft Windows 11 update fixes the broken task manager today','source':'secondary',
           'section':'teknoloji','published_at':DATE.isoformat()}
        b={**a,'source':'official'}
        c={**a,'title':a['title'].replace('11','12')}
        result=group([a,b,c],{'sources':[{'name':'official','role':'primary'}]})
        self.assertEqual(len(result),2)
        self.assertEqual(result[0]['source'],'official')
        self.assertEqual(len(result[0]['related_candidates']),1)

    def test_deadline_refuses_new_but_allows_existing_story(self):
        with tempfile.TemporaryDirectory() as d:
            room=Newsroom(d);n=DATE.timestamp();t=room.run('start',now=n)['token']
            room.run('model-start',t,now=n)
            room.run('record',t,{'event_key':'a','status':'selected','reason':'source'},now=n+1)
            with self.assertRaisesRegex(ValueError,'deadline'):
                room.run('record',t,{'event_key':'b','status':'selected','reason':'source'},now=n+1501)
            room.run('record',t,{'event_key':'a','status':'selected','reason':'source'},now=n+1501)

    def test_no_cms_post_when_uncertain_binding_missing(self):
        with tempfile.TemporaryDirectory() as d:
            room=Newsroom(d);n=DATE.timestamp();t=room.run('start',now=n)['token']
            room.run('record',t,{'event_key':'x','status':'save_intent','reason':'write'},now=n)
            client=Mock();client.get.return_value=(200,{'ok':True,'binding':None})
            result=reconcile(room,t,'x',client,now=n)
            self.assertEqual(result['status'],'uncertain')
            client.post.assert_not_called()
            self.assertEqual(room.run('status')['events']['x']['status'],'save_intent')

    def test_report_deduplicates_and_exposes_incomplete_monitoring(self):
        with tempfile.TemporaryDirectory() as d:
            state={'cycles':{},'events':{}}
            report=day_report(state,Path(d),DATE)
            self.assertEqual(report['planned'],10)
            self.assertEqual(len(report['missing']),10)
            monitor=monitoring_report(state,Path(d),DATE,DATE.isoformat())
            self.assertFalse(monitor['first_ten_complete'])
            self.assertFalse(monitor['seven_days_complete'])
            self.assertIsNone(monitor['comparison'])

    def test_timeout_kills_owned_model_process(self):
        with tempfile.TemporaryDirectory() as d:
            code,reason=run_model([sys.executable,'-c','import time; time.sleep(30)'],Path(d)/'model.json',
                                  timeout=0,now=lambda:DATE)
            self.assertNotEqual(code,0)
            self.assertEqual(reason,'model_timeout')

    def test_same_origin_reviewed_external_feed_keeps_article_links(self):
        source={'name':'News','url':'https://publisher.example/','feed_url':'https://feeds.example/news',
                'access':{'reviewed_feed_host':'feeds.example'}}
        get=Mock(return_value=feed('new',DATE))
        found=scan({'sources':[source]}, {},{},DATE,get)
        self.assertEqual(found['candidates'][0]['url'],'https://publisher.example/new')

    def test_reconcile_committed_publication_never_posts_again(self):
        with tempfile.TemporaryDirectory() as d:
            room=Newsroom(d);n=DATE.timestamp();t=room.run('start',now=n)['token']
            room.run('record',t,{'event_key':'x','status':'save_intent','reason':'write'},now=n)
            client=Mock()
            client.get.return_value=(200,{'ok':True,'binding':{'id':4,'version':2,'status':'published'},
                'draft':{'id':4,'version':2,'status':'published','slug':'existing','title':'Existing'}})
            checker=Mock(return_value={'url':'https://arenaturka.com/existing','status':200,
                                      'classification':'public_response','cookie_sent':False})
            result=reconcile(room,t,'x',client,checker,now=n)
            self.assertTrue(result['ok'])
            client.post.assert_not_called()
            saved=room.run('status')['events']['x']
            self.assertEqual(saved['cms_id'],4)
            self.assertIn('saved',saved['progress'])
            self.assertIn('anonymous',saved['progress'])
            report=day_report(room.run('status'),Path(d),DATE)
            self.assertEqual(report['published'],1)

    def test_image_denial_stops_retries_and_transient_is_bounded(self):
        from newsroom_draft import import_image
        with tempfile.TemporaryDirectory() as d:
            room=Newsroom(d);t=room.run('manual-start',manual_reason='unit test')['token']
            client=Mock()
            client.get.return_value=(200,{'csrf':'private'})
            client.import_media.return_value=(502,{'code':'fetch_failed','message':'HTTP 403'})
            first=import_image(room,t,'https://publisher.example/a.png','Görsel',client)
            again=import_image(room,t,'https://publisher.example/a.png','Görsel',client)
            self.assertEqual(first['code'],'source_denied')
            self.assertTrue(again['cached'])
            self.assertEqual(client.import_media.call_count,1)
            client.import_media.reset_mock()
            client.import_media.return_value=(504,{'code':'timeout','message':'Kaynak görsel zaman aşımına uğradı.'})
            result=import_image(room,t,'https://publisher.example/b.png','Görsel',client)
            self.assertEqual(result['failure_type'],'timeout')
            import_image(room,t,'https://publisher.example/b.png','Görsel',client)
            self.assertEqual(client.import_media.call_count,2)

    def test_checkpoint_data_survives_recreation_and_invalidates_if_changed(self):
        from newsroom_recovery import checkpoint_artifact
        with tempfile.TemporaryDirectory() as d:
            room=Newsroom(d);n=DATE.timestamp();t=room.run('start',now=n)['token']
            room.run('record',t,{'event_key':'x','status':'selected','reason':'source'},now=n)
            checkpoint_artifact(room,t,'x','research',{'source':'read evidence'},now=n)
            state=Newsroom(d).run('status')
            proof=state['events']['x']['progress']['research']
            self.assertTrue(Path(proof['path']).is_file())
            resumed=room.run('plan',now=n)['resume'][0]
            self.assertEqual(resumed['next_action'],'media')
            Path(proof['path']).write_text('changed')
            self.assertEqual(room.run('plan',now=n)['resume'][0]['next_action'],'research')

    def test_publication_record_cannot_start_after_nineteen(self):
        with tempfile.TemporaryDirectory() as d:
            room=Newsroom(d);n=DATE.replace(hour=18,minute=59).timestamp()
            t=room.run('start',now=n)['token']
            with self.assertRaisesRegex(ValueError,'window'):
                room.run('record',t,{'event_key':'x','status':'save_intent','reason':'write'},now=n+61)

    def test_uncertain_write_bypasses_old_cooldown_and_review(self):
        with tempfile.TemporaryDirectory() as d:
            room=Newsroom(d);n=DATE.timestamp();t=room.run('start',now=n)['token']
            room.run('record',t,{'event_key':'x','status':'pending','reason':'timeout','blocker':'transient'},now=n)
            room.run('record',t,{'event_key':'x','status':'save_intent','reason':'may be committed'},now=n)
            plan=room.run('plan',now=n+1)
            self.assertEqual([e['event_key'] for e in plan['reconcile']],['x'])

    def test_checkpoint_cannot_bypass_new_story_deadline(self):
        with tempfile.TemporaryDirectory() as d:
            room=Newsroom(d);n=DATE.timestamp();t=room.run('start',now=n)['token']
            room.run('model-start',t,now=n)
            room.run('record',t,{'event_key':'x','status':'pending','reason':'discovery'},now=n)
            path=Path(d)/'read.json';path.write_text('{}')
            with self.assertRaisesRegex(ValueError,'deadline'):
                room.run('checkpoint',t,{'event_key':'x','stage':'research','artifact':str(path),'reason':'read'},now=n+1501)

    def test_imported_image_reuses_receipt_without_network(self):
        from newsroom_draft import import_image
        with tempfile.TemporaryDirectory() as d:
            room=Newsroom(d);t=room.run('manual-start',manual_reason='unit test')['token']
            client=Mock()
            client.get.return_value=(200,{'csrf':'private'})
            client.import_media.return_value=(201,{'ok':True,'existing':False,'item':{'id':7,'url':'https://arenaturka.com/media/a.jpg'}})
            import_image(room,t,'https://publisher.example/a.jpg','Görsel',client)
            for i in range(3):
                result=import_image(room,t,'https://publisher.example/a.jpg','Görsel',client)
                self.assertTrue(result['cached'])
            self.assertEqual(client.import_media.call_count,1)

    def test_pending_before_selection_appears_in_cycle_notification(self):
        from newsroom_runtime import cycle_summary, notification
        with tempfile.TemporaryDirectory() as d:
            room=Newsroom(d);n=DATE.timestamp();t=room.run('start',now=n)['token']
            room.run('record',t,{'event_key':'cover-failed','status':'pending','reason':'no cover','blocker':'transient'},now=n)
            room.run('complete',t,now=n+1)
            state=room.run('status')
            summary=cycle_summary(state,Path(d),'2026-12-12T11')
            self.assertEqual(summary['pending'],1)
            self.assertEqual(summary['outcome'],'partial')
            self.assertIn('1 haber bekliyor',notification(state,Path(d),'2026-12-12T11'))

    def test_article_exposes_source_links_without_following_them(self):
        from newsroom_commands import read_article
        get=Mock(return_value=b'<article><p>Source <a href="https://official.example/notice">official notice</a><a href="javascript:bad()">bad</a></p></article>')
        result=read_article('https://publisher.example/news',{'sources':[]},{},get)
        self.assertEqual(result['source_links'],[{'url':'https://official.example/notice','text':'official notice'}])
        self.assertEqual(get.call_count,1)
