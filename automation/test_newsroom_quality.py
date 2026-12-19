import hashlib
import json
from datetime import datetime,timedelta,timezone
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock
from zoneinfo import ZoneInfo
from newsroom import Newsroom
from newsroom_reader import extract_article,split_text
from newsroom_quality import validate_claim_review,validate_media_usage,persist_claim_review,QualityError,update_proposal,refresh_proposals
from newsroom_postcheck import manifest,check_page,process_jobs
from newsroom_review import build_review,render,write_review,ranking_metrics,update_quality_pilot

DATE=datetime(2026,12,12,11,tzinfo=ZoneInfo('Europe/Istanbul'))

class QualityTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name);self.room=Newsroom(self.root)
        self.token=self.room.run('scheduled-start',now=DATE.timestamp())['token']
        self.slot='2026-12-12T11'
        self.room.run('record',self.token,{'event_key':'story','status':'selected','reason':'source','source_url':'https://official.example/news'},now=DATE.timestamp())
        self.source=self.root/'runs'/self.slot/'read-article-test.json'
        self.source.write_text(json.dumps({'ok':True,'url':'https://official.example/news','text_full':'The game releases on December 12, 2026.',
                                          'text':'The game releases on December 12, 2026.','reading_complete':True,'media':{'version':1,'images':[],'truncated':False}}))
        self.draft={'id':7,'version':1,'status':'published','title':'Oyun 12 Aralık tarihinde çıkıyor','excerpt':'Oyun tarihi açıklandı.',
                    'content':'<p>Oyun 12 Aralık tarihinde çıkıyor.</p>','cover':'https://arenaturka.com/media/cover.jpg','game':None}
        self.spec={'event_key':'story','reason':'source','draft':self.draft,
                   'media_review':{'sources':[{'evidence':str(self.source),'decisions':{}}],'asset_usage':[{'url':self.draft['cover'],'source_url':'https://official.example/news','assessment':'reviewed',
                                                   'credit':'Yayıncı','context':'Duyurulan oyunun resmi tanıtım görseli.'}]},
                   'claim_review':{'version':1,'reviewed_fields':['title','excerpt','content'],'critical_claims_complete':True,'claims':[{
                       'category':'date','field':'title','text':self.draft['title'],'verdict':'confirmed','evidence':str(self.source),
                       'evidence_sha256':hashlib.sha256(self.source.read_bytes()).hexdigest(),
                       'quote':'The game releases on December 12, 2026.'}]}}

    def test_claim_review_binds_final_draft_and_source(self):
        self.assertEqual(validate_claim_review(self.room,self.spec,self.draft)['status'],'passed')
        evidence=persist_claim_review(self.room,self.token,self.spec,self.draft,DATE.timestamp())
        self.assertTrue(Path(evidence).exists())
        self.assertIn('claim_review_evidence',self.room.run('status')['events']['story'])

    def test_changed_source_and_unread_parts_block(self):
        self.source.write_text('{}')
        with self.assertRaisesRegex(QualityError,'changed'):validate_claim_review(self.room,self.spec,self.draft)
        data={'ok':True,'url':'https://official.example/news','text_full':self.spec['claim_review']['claims'][0]['quote'],'reading_complete':False}
        self.source.write_text(json.dumps(data))
        self.spec['claim_review']['claims'][0]['evidence_sha256']=hashlib.sha256(self.source.read_bytes()).hexdigest()
        with self.assertRaisesRegex(QualityError,'every part'):validate_claim_review(self.room,self.spec,self.draft)

    def test_claim_cannot_be_unresolved_unquoted_or_detached(self):
        claim=self.spec['claim_review']['claims'][0]
        claim['verdict']='unresolved'
        with self.assertRaises(QualityError):validate_claim_review(self.room,self.spec,self.draft)
        claim['verdict']='confirmed';claim['quote']='An invented release statement.'
        with self.assertRaisesRegex(QualityError,'passage'):validate_claim_review(self.room,self.spec,self.draft)
        claim['quote']='The game releases on December 12, 2026.'
        with self.assertRaisesRegex(QualityError,'match'):validate_claim_review(self.room,self.spec,{**self.draft,'title':'Başka bir başlık'})

    def test_rumor_keeps_attribution(self):
        claim=self.spec['claim_review']['claims'][0];claim['category']='rumor'
        with self.assertRaisesRegex(QualityError,'Rumor'):validate_claim_review(self.room,self.spec,self.draft)
        claim.update(verdict='attributed',attribution='Oyun')
        self.assertEqual(validate_claim_review(self.room,self.spec,self.draft)['status'],'passed')

    def test_cover_and_body_require_usage_context(self):
        self.assertTrue(validate_media_usage(self.spec,self.draft))
        draft={**self.draft,'content':'<figure><img src="https://arenaturka.com/media/other.jpg" alt="Ekran"><figcaption>Kaynak</figcaption></figure>'}
        with self.assertRaisesRegex(QualityError,'missing'):validate_media_usage(self.spec,draft)
        self.spec['media_review']['asset_usage'][0]['context']='x'
        with self.assertRaises(QualityError):validate_media_usage(self.spec,self.draft)

    def test_quality_gate_prevents_cms_post(self):
        from newsroom_draft import save_draft
        client=Mock();client.get.return_value=(200,{'csrf':'secret'})
        spec={'event_key':'story','reason':'source','draft':{'title':self.draft['title'],'excerpt':self.draft['excerpt'],
              'content':'<p>Oyun tarihi açıklandı. <a href="https://arenaturka.com/oyun">Oyun</a></p>',
              'category_id':1,'author_id':1,'cover':self.draft['cover'],'game_id':1,'tag_ids':[1]}}
        with self.assertRaises(QualityError):
            save_draft(self.room,self.token,spec,client,now=DATE,search=Mock(return_value={'ok':True,'items':[]}))
        client.post.assert_not_called()

    def test_article_jsonld_and_foreign_article_identity(self):
        html='<script type="application/ld+json">'+json.dumps({'@type':'NewsArticle','url':'https://official.example/news','articleBody':'Full published article body.'})+'</script>'
        result=extract_article(html,'https://official.example/news','')
        self.assertEqual(result['extraction_method'],'jsonld_article')
        self.assertTrue(result['text'])
        self.assertEqual(extract_article(html,'https://official.example/other','')['text'],'')
        self.assertEqual(len(split_text('x'*16001)),3)

    def test_main_article_excludes_navigation_and_void_tags(self):
        html='<nav><p>Menu</p></nav><article><p>First<img src="a"> fact.</p><p>Second.</p></article><footer>Footer</footer>'
        result=extract_article(html,'https://official.example/news','')
        self.assertIn('First fact.',result['text'])
        self.assertNotIn('Menu',result['text'])
        self.assertNotIn('Footer',result['text'])

    def test_steam_does_not_claim_hub_is_official(self):
        result=extract_article('<article><p>Announcement.</p></article>','https://store.steampowered.com/news/app/123/view/456','')
        self.assertEqual(result['source_identity']['app_id'],'123')
        self.assertEqual(result['source_identity']['official_status'],'requires_publisher_verification')

    def test_public_page_checks_title_body_cover_and_alt(self):
        expected=manifest(self.draft)
        html='<h1>'+self.draft['title']+'</h1><img data-image-role="hero" src="'+self.draft['cover']+'">'+self.draft['content']
        page={'status':200,'type':'text/html','body':html.encode()}
        self.assertEqual(check_page(expected,page,'https://arenaturka.com/story'),[])
        self.assertIn('title_mismatch',check_page(expected,{**page,'body':b'<h1>Wrong</h1>'},'https://arenaturka.com/story'))

    def test_postchecks_are_bounded_and_preserve_changed_editor_version(self):
        expected=manifest(self.draft)
        with self.room.locked() as state:
            state['postchecks']={'7-1':{'event_key':'story','url':'https://arenaturka.com/story','expected':expected,'status':'pending'}}
        client=Mock();client.get.return_value=(200,{'draft':self.draft})
        html='<h1>'+self.draft['title']+'</h1><img data-image-role="hero" src="'+self.draft['cover']+'">'+self.draft['content']
        get=Mock(side_effect=[{'status':200,'type':'text/html','body':html.encode()},{'status':200,'type':'image/jpeg','body':b'img'}])
        result=process_jobs(self.room,client,get,budget=1,now=DATE)
        self.assertEqual(result['checked_resources'],1)
        self.assertEqual(self.room.run('status')['postchecks']['7-1']['status'],'incomplete')
        client.get.return_value=(200,{'draft':{**self.draft,'version':2}})
        process_jobs(self.room,client,get,budget=1,now=DATE+timedelta(minutes=6))
        self.assertEqual(self.room.run('status')['postchecks']['7-1']['status'],'changed')
        client.post.assert_not_called()

    def test_update_proposal_only_reads_and_marks_stale_without_refreshing_version(self):
        client=Mock();client.get.return_value=(200,{'draft':self.draft})
        spec={**self.spec,'cms_id':7,'changes':[{'before':self.draft['content'],'after':self.draft['content']+'<p>Yeni ayrıntı.</p>'}]}
        result=update_proposal(self.room,spec,client)
        path=Path(result['evidence']);proposal=json.loads(path.read_text())
        self.assertEqual(proposal['captured_version'],1)
        client.get.return_value=(200,{'draft':{**self.draft,'version':2}})
        refresh_proposals(self.room,client,now=DATE+timedelta(minutes=10))
        updated=json.loads(path.read_text())
        self.assertEqual(updated['status'],'stale')
        self.assertEqual(updated['captured_version'],1)
        client.post.assert_not_called()

    def test_local_report_escapes_source_html_and_rejects_unsafe_links(self):
        with self.room.locked() as state:
            state['events']['story'].update(status='pending',title='<script>alert(1)</script>',source_url='javascript:alert(2)',reason='<img onerror=alert(3)>')
        data=build_review(self.room.run('status'),self.root,DATE)
        html=render(data)
        self.assertIn('&lt;script&gt;',html)
        self.assertNotIn('href="javascript:',html)
        self.assertNotIn('<img onerror=',html)
        result=write_review(self.room,DATE)
        self.assertTrue(Path(result['html']).exists())
        self.assertEqual(Path(result['html']).stat().st_mode&0o777,0o600)

    def test_pilot_preserves_baseline_and_old_monitoring(self):
        report=update_quality_pilot(self.room,DATE)
        self.assertFalse(report['ready_for_comparison'])
        later=update_quality_pilot(self.room,DATE+timedelta(days=8))
        self.assertTrue(later['ready_for_comparison'])
        self.assertEqual(report['baseline'],later['baseline'])
        self.assertFalse((self.root/'reports'/'monitoring.json').exists())

    def test_public_steam_payload_is_bound_to_announcement_and_hides_unused_fields(self):
        from html import escape
        event={'gid':'456','appid':123,'published':True,'hidden':False,'clan_steamid':'public_group',
               'server_password':'not-for-output','announcement_body':{'body':'[p]Official update text.[/p][img]https://cdn.example/a.jpg[/img]'}}
        html='<div data-partnereventstore="'+escape(json.dumps([event]),quote=True)+'"></div>'
        result=extract_article(html,'https://store.steampowered.com/news/app/123/view/456','')
        self.assertEqual(result['extraction_method'],'steam_public_announcement')
        self.assertIn('Official update text.',result['text'])
        self.assertIn('<img',result['media_html'])
        self.assertNotIn('not-for-output',json.dumps(result))
        wrong=extract_article(html,'https://store.steampowered.com/news/app/123/view/999','')
        self.assertEqual(wrong['text'],'')

    def test_gzip_transport_decodes_before_html_and_bounds_expansion(self):
        from newsroom_commands import fetch
        from unittest.mock import patch
        import gzip
        response=Mock()
        response.headers={'Content-Encoding':'gzip'}
        response.read.return_value=gzip.compress(b'<article><p>Decoded article.</p></article>')
        context=Mock();context.__enter__=Mock(return_value=response);context.__exit__=Mock(return_value=False)
        opener=Mock();opener.open.return_value=context
        with patch('urllib.request.build_opener',return_value=opener):
            self.assertIn(b'Decoded article',fetch('https://publisher.example/news'))
            response.read.return_value=gzip.compress(b'x'*(2*1024*1024+100))
            with self.assertRaisesRegex(ValueError,'size limit'):fetch('https://publisher.example/large')

    def test_review_redacts_credentials_and_reuses_saved_draft(self):
        from newsroom_review import redact
        self.assertNotIn('a'*64,redact('arn_'+'a'*64))
        folder=self.root/'runs'/self.slot
        body=folder/'draft-body.html';body.write_text('<p>Prepared body.</p>')
        (folder/'draft-story.json').write_text(json.dumps({'event_key':'story','section':'oyun','draft':{
            'title':'Hazır başlık','content_file':str(body)}}))
        data=build_review(self.room.run('status'),self.root,DATE)
        self.assertEqual(data['cards'][0]['title'],'Hazır başlık')
        self.assertIn('Prepared body',data['cards'][0]['prepared_text'])

    def test_body_caption_must_be_present_on_actual_page(self):
        body='<figure><img src="https://arenaturka.com/media/body.jpg" alt="Ekran"><figcaption>Kaynak: Yayıncı</figcaption></figure>'
        expected=manifest({**self.draft,'content':self.draft['content']+body})
        html='<h1>'+self.draft['title']+'</h1><img data-image-role="hero" src="'+self.draft['cover']+'">'+self.draft['content']+body.replace('<figcaption>Kaynak: Yayıncı</figcaption>','')
        issues=check_page(expected,{'status':200,'type':'text/html','body':html.encode()},'https://arenaturka.com/story')
        self.assertTrue('missing_image_attribution' in issues or 'caption_mismatch' in issues)

    def test_read_part_updates_canonical_evidence_without_another_fetch(self):
        from newsroom_commands import dispatch
        from unittest.mock import patch
        import io,contextlib
        room=Newsroom(self.root/'parts')
        token=room.run('manual-start',manual_reason='test reader')['token']
        article={'ok':True,'url':'https://official.example/long','text':'x'*8000,'_full_text':'x'*16001,
                 'parts_total':3,'read_parts':[1],'reading_complete':False,'media':{'truncated':False}}
        with patch('newsroom_commands.read_article',return_value=article) as reader:
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(dispatch(['read-article',article['url'],'--token',token],room),0)
                self.assertEqual(dispatch(['read-part',article['url'],'--part','2','--token',token],room),0)
                self.assertEqual(dispatch(['read-part',article['url'],'--part','3','--token',token],room),0)
            self.assertEqual(reader.call_count,1)
        slot=room.run('status')['lease']['slot']
        files=list((room.root/'runs'/slot).glob('read-article-*.json'))
        saved=json.loads(files[0].read_text())
        self.assertTrue(saved['reading_complete'])
        self.assertEqual(saved['read_parts'],[1,2,3])

    def test_ranking_handles_sparse_and_invalid_source_counts_after_pilot(self):
        folder = self.root/'review'
        folder.mkdir()
        (folder/'quality-pilot.json').write_text(json.dumps({'started_at': DATE.isoformat()}))
        (folder/'index.json').write_text(json.dumps({'source_metrics': {
            'empty_only': {'empty': 3},
            'readable_only': {'readable': 3},
            'mixed': {'readable': 1, 'empty': 3},
            'too_few': {'empty': 2},
            'bad_count': {'readable': None, 'empty': 3},
            'negative': {'readable': -1, 'empty': 4},
            'bad_entry': None,
        }}))
        end = DATE + timedelta(days=7)
        self.assertEqual(ranking_metrics(self.root, end-timedelta(seconds=1)), {})
        self.assertEqual(ranking_metrics(self.root, end),
                         {'empty_only': 0.0, 'readable_only': 1.0, 'mixed': 0.25})

    def test_corrupt_derived_pilot_does_not_enable_ranking_or_destroy_baseline(self):
        folder=self.root/'review';folder.mkdir()
        path=folder/'quality-pilot.json';path.write_text('broken')
        (folder/'index.json').write_text('{}')
        self.assertEqual(ranking_metrics(self.root,DATE),{})
        result=update_quality_pilot(self.room,DATE)
        self.assertEqual(result['status'],'unavailable')
        self.assertEqual(path.read_text(),'broken')

    def test_postcheck_errors_are_bounded_and_alert_once(self):
        expected=manifest(self.draft)
        with self.room.locked() as state:
            state['postchecks']={str(i):{'event_key':'story','url':'https://arenaturka.com/story','expected':expected,'status':'pending'} for i in range(8)}
        client=Mock();client.get.side_effect=OSError('offline')
        result=process_jobs(self.room,client,Mock(),now=DATE)
        self.assertEqual(result['checked_jobs'],3)
        self.assertEqual(client.get.call_count,3)

    def test_attribution_is_checked_per_image(self):
        body='<figure><img src="https://arenaturka.com/media/a.jpg" alt="A"><figcaption>Kaynak A</figcaption></figure><figure><img src="https://arenaturka.com/media/b.jpg" alt="B"><figcaption>Kaynak B</figcaption></figure>'
        expected=manifest({**self.draft,'content':self.draft['content']+body})
        page='<h1>'+self.draft['title']+'</h1><img data-image-role="hero" src="'+self.draft['cover']+'">'+self.draft['content']+body.replace('<figcaption>Kaynak B</figcaption>','')
        issues=check_page(expected,{'status':200,'type':'text/html','body':page.encode()},'https://arenaturka.com/story')
        self.assertIn('caption_mismatch',issues)

    def test_managed_worker_cannot_replace_owner_or_close_sibling_work(self):
        from unittest.mock import patch
        with patch.dict('os.environ',{'ARENA_NEWSROOM_MANAGED':'1'}):
            with self.assertRaisesRegex(ValueError,'cannot start'):
                self.room.run('manual-start',manual_reason='invented approval',now=DATE.timestamp())
            result=self.room.run('complete',self.token,now=DATE.timestamp())
            self.assertEqual(result['status'],'completion_requested')
            self.assertEqual(self.room.run('status')['cycles'][self.slot]['status'],'running')
            self.room.run('record',self.token,{'event_key':'second','status':'selected','reason':'still working'},now=DATE.timestamp())
        self.room.run('complete',self.token,now=DATE.timestamp())
        self.assertEqual(self.room.run('status')['cycles'][self.slot]['status'],'completed')

    def test_headline_attribution_can_be_in_article_body(self):
        claim=self.spec['claim_review']['claims'][0]
        claim.update(verdict='attributed',attribution='Yayıncı açıklamasına göre')
        draft={**self.draft,'content':self.draft['content']+'<p>Yayıncı açıklamasına göre bilgiler paylaşıldı.</p>'}
        self.assertEqual(validate_claim_review(self.room,self.spec,draft)['status'],'passed')

    def test_validation_failure_reason_survives_deferred_completion(self):
        self.room.run('validation-error',self.token,{'event_key':'story','reason':'cover repeated','waiting_for':'media'},now=DATE.timestamp())
        self.room.run('complete',self.token,now=DATE.timestamp())
        event=self.room.run('status')['events']['story']
        self.assertEqual(event['last_error'],'cover repeated')
        self.assertEqual(event['waiting_for'],'media')

    def test_reviewed_publication_records_quality_and_queues_postcheck(self):
        from newsroom_draft import save_draft
        draft={'title':self.draft['title'],'excerpt':self.draft['excerpt'],
               'content':'<p>Oyun 12 Aralık tarihinde çıkıyor. <a href="https://arenaturka.com/oyun/test">Oyun</a></p>',
               'cover':self.draft['cover'],'category_id':1,'author_id':1,'game_id':1,'tag_ids':[1]}
        spec={**self.spec,'draft':draft}
        reread={'id':7,'version':1,'status':'published','slug':'test-review','title':draft['title'],
                'cover':draft['cover'],'content':draft['content'],'game':1}
        client=Mock()
        client.get.side_effect=[(200,{'csrf':'private'}),(200,{'ok':True,'binding':{'id':7,'unchanged_since_write':True},'draft':reread})]
        client.post.return_value=(201,{'ok':True,'id':7,'version':1})
        result=save_draft(self.room,self.token,spec,client,now=DATE,search=Mock(return_value={'ok':True,'items':[]}))
        self.assertTrue(result['ok'])
        state=self.room.run('status')
        self.assertEqual(state['events']['story']['status'],'published')
        self.assertIn('claim_review_evidence',state['events']['story'])
        self.assertEqual(state['postchecks']['7-1']['status'],'pending')
        self.assertEqual(client.post.call_count,1)

    def test_article_media_scope_keeps_body_images_and_excludes_other_page_cards(self):
        from newsroom_commands import read_article
        cards=''.join('<img src="https://cdn.example/card'+str(i)+'.jpg">' for i in range(70))
        page=('<div class="cards">'+cards+'</div><div class="article-body"><p>Actual article text.</p><img src="https://cdn.example/body.jpg"></div>').encode()
        result=read_article('https://publisher.example/news',{'sources':[]},{},Mock(return_value=page))
        self.assertFalse(result['media']['truncated'])
        self.assertEqual(len(result['media']['images']),1)
        self.assertEqual(result['media']['images'][0]['urls'],['https://cdn.example/body.jpg'])

    def test_delivery_variants_group_without_losing_asset_urls(self):
        from newsroom_media import extract_images
        html='<article>'+''.join('<img src="https://cdn.example/same.jpg?w='+str(i)+'&amp;q=60">' for i in range(70))+'</article>'
        result=extract_images(html,'https://publisher.example/news')
        self.assertFalse(result['truncated'])
        self.assertEqual(len(result['images']),1)
        self.assertEqual(len(result['images'][0]['urls']),70)
