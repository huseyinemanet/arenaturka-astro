import json
from pathlib import Path
import tempfile
import unittest
from datetime import datetime, timezone
from unittest.mock import Mock
from newsroom import Newsroom
from newsroom_workflow import compact_plan
from newsroom_commands import scan, parse_feed, cms_search, RestrictedRedirect, brief
from newsroom_report import merge_section, report

NOW = datetime(2026,10,31,9,tzinfo=timezone.utc)
FEED = b'<rss><channel><item><title>Game announcement</title><link>https://example.com/story</link><pubDate>Sat, 31 Oct 2026 08:00:00 GMT</pubDate></item></channel></rss>'


class HelpersTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.room = Newsroom(self.tmp.name)
        self.token = self.room.run('start', now=NOW.timestamp())['token']

    def record(self, key, **fields):
        return self.room.run('record', self.token, {'event_key': key, 'status': 'selected', 'reason': 'verified event', **fields}, now=NOW.timestamp()+1)

    def test_new_limit_is_persistent_and_does_not_lose_discovery(self):
        for i in range(10):
            self.record(f'new-{i}')
        plan = compact_plan(self.room.run('plan', now=NOW.timestamp()+2))
        self.assertEqual(plan['remaining']['new'], 0)
        with self.assertRaisesRegex(ValueError, 'limit'):
            self.record('c')
        self.record('c', status='pending', source_url='https://example.com/c')
        self.assertEqual(self.room.run('status')['events']['c']['status'], 'pending')
        with self.assertRaisesRegex(ValueError, 'limit'):
            self.record('c')

    def test_backlog_limit_is_separate_and_atomic(self):
        with self.room.locked() as state:
            for i in range(4):
                state['events'][str(i)] = {'status': 'pending', 'reason': 'existing'}
        for i in range(3):
            self.record(str(i))
        before = (self.room.root/'state.json').read_bytes()
        with self.assertRaisesRegex(ValueError, 'limit'):
            self.record('3')
        self.assertEqual(before, (self.room.root/'state.json').read_bytes())
        self.record('new')

    def test_compact_plan_hides_unchanged_waiting_and_history(self):
        for i in range(21):
            self.record(str(i), status='pending', blocker='human_action')
        result = compact_plan(self.room.run('plan', now=NOW.timestamp()+2))
        self.assertEqual(result['waiting_counts'], {'human_action': 21})
        self.assertNotIn('waiting', result)
        self.assertEqual(result['resume'], [])

    def test_blocker_cannot_clear_without_evidence(self):
        self.record('a', status='pending', blocker='human_action')
        with self.assertRaises(KeyError):
            self.record('a', blocker=None)
        proof = self.room.root/'proof.txt'
        proof.write_text('Specific observed condition changed')
        self.record('a', blocker=None, condition_change_evidence=str(proof))

    def test_source_policy_denial_performs_no_http(self):
        get = Mock(side_effect=AssertionError('Must not fetch'))
        result = scan({'sources':[{'name':'blocked','url':'https://example.com','access':{'status':'policy_blocked'}}]}, {}, {}, NOW, get)
        self.assertEqual(result['candidates'], [])
        get.assert_not_called()

    def test_cached_denial_is_not_retried_next_hour(self):
        get = Mock(side_effect=AssertionError('Must not fetch'))
        source = {'name':'one','url':'https://example.com'}
        cache = {'sources': {'one': {'source':'one','status':'access_denied',
                                     'retry_after':'2026-11-01T08:00:00+00:00'}}}
        self.assertEqual(scan({'sources':[source]}, {}, cache, NOW, get)['sources'][0]['status'], 'access_denied')
        get.assert_not_called()

    def test_feed_discovery_dedup_keeps_fact_verification_false(self):
        source = {'name':'one','url':'https://example.com','feed_url':'https://example.com/feed'}
        get = Mock(return_value=FEED)
        first = scan({'sources':[source]}, {}, {}, NOW, get)
        self.assertEqual(len(first['candidates']), 1)
        self.assertFalse(first['candidates'][0]['fact_verified'])
        self.assertFalse(first['coverage_complete'])
        second = scan({'sources':[source]}, {}, {'seen_urls':first['seen_urls']}, NOW, get)
        self.assertEqual(second['candidates'], [])

    def test_undated_and_future_feed_items_not_candidates(self):
        for feed in (FEED.replace(b'08:00:00', b'12:00:00'), FEED.replace(b'Sat, 31 Oct 2026 08:00:00 GMT', b'unknown')):
            self.assertEqual(parse_feed(feed, 'https://example.com', NOW, NOW), [])

    def test_feed_cannot_expand_entities(self):
        with self.assertRaises(ValueError):
            parse_feed(b'<!DOCTYPE rss [<!ENTITY a "x">]><rss/>', 'https://example.com', NOW, NOW)

    def test_cms_no_cookie_does_not_claim_empty_search(self):
        get = Mock()
        self.assertFalse(cms_search('albums', 'GTA', get=get)['ok'])
        get.assert_not_called()

    def test_album_identity_and_pagination_retained_without_large_html(self):
        get = Mock(return_value=b'{"items":[{"id":"album-1","preview":"large","items":[],"count":99}],"pages":3,"total":45}')
        result = cms_search('albums', 'GTA', 'session', get)
        self.assertEqual(result['items'][0]['id'], 'album-1')
        self.assertNotIn('preview', result['items'][0])
        self.assertEqual(result['pages'], 3)

    def test_redirect_cannot_leak_cookie_to_other_host(self):
        with self.assertRaises(ValueError):
            RestrictedRedirect('arenaturka.com').redirect_request(None,None,302,'',{},'https://elsewhere.com/')

    def test_report_preserves_user_text_and_idempotent_section(self):
        original = 'User notes\nOld report\n'
        updated = merge_section(original, '2026-10-31', 'Two drafts')
        self.assertTrue(updated.startswith(original))
        self.assertEqual(merge_section(updated, '2026-10-31', 'Two drafts'), updated)
        self.assertIn('Three drafts', merge_section(updated, '2026-10-31', 'Three drafts'))

    def test_report_ambiguous_marker_fails(self):
        with self.assertRaises(ValueError):
            merge_section('<!-- newsroom:2026-10-31:start -->', '2026-10-31', 'x')

    def test_report_intent_prevents_second_create(self):
        summary = self.room.root/'summary.md'
        summary.write_text('Draft summary')
        from zoneinfo import ZoneInfo
        date = datetime.now(ZoneInfo('Europe/Istanbul')).date().isoformat()
        receipts = self.room.root/'reports'
        receipts.mkdir()
        (receipts/(date+'.json')).write_text('{"status":"delivery_intent"}')
        api = Mock(return_value=[])
        with self.assertRaisesRegex(ValueError, 'reconciliation'):
            report(self.room, self.token, summary, apply=True, api=api)
        self.assertEqual(api.call_count, 1)


    def test_full_text_required_source_is_still_scanned(self):
        source = {'name':'one','url':'https://example.com','feed_url':'https://example.com/feed'}
        state = {'sources': {'one': {'status':'full_text_required'}}}
        self.assertEqual(len(scan({'sources':[source]}, state, {}, NOW, Mock(return_value=FEED))['candidates']), 1)

    def test_recent_rendered_coverage_is_reused_only_without_new_feed_items(self):
        source = {'name':'one','url':'https://example.com','feed_url':'https://example.com/feed'}
        record = {'status':'ok', 'checked_at':'2026-10-31T08:50:00+00:00',
                  'covered_through':'2026-10-31T08:45:00+00:00'}
        state = {'sources': {'one':record}}
        result = scan({'sources':[source]}, state, {}, NOW, Mock(return_value=FEED))
        self.assertEqual(result['sources'][0]['status'], 'coverage_current')
        record['covered_through'] = '2026-10-31T07:00:00+00:00'
        result = scan({'sources':[source]}, state, {}, NOW, Mock(return_value=FEED))
        self.assertEqual(result['sources'][0]['status'], 'discovery_only')
        record['covered_through'] = '2026-10-31T08:45:00+00:00'
        record['checked_at'] = '2026-10-31T07:30:00+00:00'
        result = scan({'sources':[source]}, state, {}, NOW, Mock(return_value=FEED))
        self.assertEqual(result['sources'][0]['status'], 'discovery_only')

    def test_recent_rendered_coverage_without_feed_expires(self):
        source = {'name':'one','url':'https://example.com'}
        state = {'sources': {'one': {'status':'ok', 'checked_at':'2026-10-31T08:50:00+00:00'}}}
        result = scan({'sources':[source]}, state, {}, NOW, Mock(return_value=b'<html/>'))
        self.assertEqual(result['sources'][0]['status'], 'coverage_current')
        state['sources']['one']['checked_at'] = '2026-10-31T07:30:00+00:00'
        result = scan({'sources':[source]}, state, {}, NOW, Mock(return_value=b'<html/>'))
        self.assertEqual(result['sources'][0]['status'], 'needs_rendered_discovery')

    def test_recent_rendered_coverage_survives_discovery_failure(self):
        source = {'name':'one','url':'https://example.com','feed_url':'https://example.com/feed'}
        state = {'sources': {'one': {'status':'ok', 'checked_at':'2026-10-31T08:50:00+00:00',
                                    'covered_through':'2026-10-31T08:50:00+00:00'}}}
        failed = Mock(side_effect=ValueError('Response size limit exceeded'))
        result = scan({'sources':[source]}, state, {}, NOW, failed)
        self.assertEqual(result['sources'][0]['status'], 'coverage_current')
        self.assertEqual(result['sources'][0]['discovery_error'], 'ValueError')
        state['sources']['one']['checked_at'] = '2026-10-31T07:30:00+00:00'
        result = scan({'sources':[source]}, state, {}, NOW, failed)
        self.assertEqual(result['sources'][0]['status'], 'transient')

    def test_seen_urls_expire_and_accept_legacy_list(self):
        source = {'name':'one','url':'https://example.com','feed_url':'https://example.com/feed'}
        legacy = scan({'sources':[source]}, {}, {'seen_urls':['https://example.com/story']}, NOW, Mock(return_value=FEED))
        self.assertEqual(legacy['candidates'], [])
        old = {'https://example.com/story': '2026-10-20T00:00:00+00:00'}
        self.assertEqual(len(scan({'sources':[source]}, {}, {'seen_urls':old}, NOW, Mock(return_value=FEED))['candidates']), 1)

    def test_brief_is_idle_only_without_candidates_or_jobs(self):
        found = {'candidates': [], 'queued_total': 0, 'sources': [{'source':'one','status':'policy_blocked'}]}
        self.assertTrue(brief(found, self.room.run('plan'))['idle'])
        self.record('a')
        self.assertFalse(brief(found, self.room.run('plan', now=NOW.timestamp()+2))['idle'])

    def test_read_only_plan_does_not_rewrite_state(self):
        path = self.room.root/'state.json'
        before = path.stat().st_mtime_ns
        self.room.run('plan'); self.room.run('status')
        self.assertEqual(path.stat().st_mtime_ns, before)

    def test_brief_keeps_unverified_feed_coverage_and_denials_visible(self):
        found = {'candidates': [], 'queued_total': 0, 'sources': [
            {'source':'feed', 'status':'discovery_only'},
            {'source':'retry', 'status':'cooldown', 'retry_after':NOW.isoformat()},
            {'source':'denied', 'status':'access_denied'},
            {'source':'policy', 'status':'policy_blocked'}]}
        result = brief(found, self.room.run('plan'))
        self.assertFalse(result['idle'])  # Unread source windows are work, even without candidates.
        self.assertEqual([x['source'] for x in result['sources_needing_attention']], ['feed'])
        self.assertEqual(result['sources_waiting'], [{'source':'retry', 'status':'cooldown', 'retry_after':NOW.isoformat()}])
        self.assertEqual([x['source'] for x in result['blocked_sources']], ['denied', 'policy'])

    def feed(self, *dates):
        items = ''.join(f'<item><title>Story {i}</title><link>https://example.com/s{i}</link><pubDate>{d}</pubDate></item>'
                        for i, d in enumerate(dates))
        return f'<rss><channel>{items}</channel></rss>'.encode()

    def test_feed_reaching_window_start_is_verified(self):
        source = {'name':'one','url':'https://example.com','feed_url':'https://example.com/feed'}
        state = {'sources': {'one': {'status':'ok', 'checked_at':'2026-10-31T06:00:00+00:00',
                                    'covered_through':'2026-10-31T06:00:00+00:00'}}}
        # Window starts two hours before the watermark: 04:00.
        body = self.feed('Sat, 31 Oct 2026 08:00:00 GMT', 'Sat, 31 Oct 2026 03:00:00 GMT')
        result = scan({'sources':[source]}, state, {}, NOW, Mock(return_value=body))['sources'][0]
        self.assertEqual(result['status'], 'feed_verified')
        self.assertTrue(result['window_covered'])
        self.assertEqual(result['covered_through'], NOW.isoformat())
        self.assertEqual([x['url'] for x in result['items']], ['https://example.com/s0'])

    def test_short_or_undated_feed_is_not_verified(self):
        source = {'name':'one','url':'https://example.com','feed_url':'https://example.com/feed'}
        state = {'sources': {'one': {'status':'ok', 'checked_at':'2026-10-31T06:00:00+00:00',
                                    'covered_through':'2026-10-31T06:00:00+00:00'}}}
        for body in (self.feed('Sat, 31 Oct 2026 08:00:00 GMT', 'Sat, 31 Oct 2026 05:00:00 GMT'),
                     self.feed('Sat, 31 Oct 2026 03:00:00 GMT', 'unknown')):
            result = scan({'sources':[source]}, state, {}, NOW, Mock(return_value=body))['sources'][0]
            self.assertEqual(result['status'], 'discovery_only')
            self.assertFalse(result['window_covered'])
            self.assertNotIn('covered_through', result)

    def test_old_watermark_needs_only_queue_window(self):
        source = {'name':'one','url':'https://example.com','feed_url':'https://example.com/feed'}
        state = {'sources': {'one': {'status':'ok', 'checked_at':'2026-10-20T06:00:00+00:00',
                                    'covered_through':'2026-10-20T06:00:00+00:00'}}}
        body = self.feed('Sat, 31 Oct 2026 08:00:00 GMT', 'Tue, 27 Oct 2026 23:00:00 GMT')
        result = scan({'sources':[source]}, state, {}, NOW, Mock(return_value=body))['sources'][0]
        self.assertEqual(result['status'], 'feed_verified')
        self.assertEqual(result['verified_from'], '2026-10-28T09:00:00+00:00')

    def test_discover_records_verified_feed_with_evidence(self):
        import newsroom_commands
        from newsroom_commands import discover
        config = Path(self.tmp.name)/'config'
        config.mkdir()
        (config/'sources.json').write_text(json.dumps({'sources':[
            {'name':'One Feed','url':'https://example.com','feed_url':'https://example.com/feed'}]}))
        original, newsroom_commands.BASE = newsroom_commands.BASE, config
        self.addCleanup(setattr, newsroom_commands, 'BASE', original)
        body = self.feed('Sat, 31 Oct 2026 08:00:00 GMT', 'Thu, 29 Oct 2026 08:00:00 GMT')
        # discover renews with the real clock, so hold a lease that is live now.
        token = self.room.run('manual-start', manual_reason='test discovery')['token']
        state = self.room.run('status')
        found = discover(self.room, state, token, now=NOW, get=Mock(return_value=body))
        self.assertEqual(found['sources'][0]['status'], 'feed_verified')
        self.assertNotIn('items', found['sources'][0])
        recorded = self.room.run('status')['sources']['One Feed']
        self.assertEqual(recorded['status'], 'ok')
        self.assertEqual(recorded['covered_through'], NOW.isoformat())
        evidence = json.loads(Path(recorded['evidence']['path']).read_text())
        self.assertEqual(evidence['oldest_entry'], '2026-10-29T08:00:00+00:00')
        cache = json.loads((self.room.root/'discovery.json').read_text())
        self.assertNotIn('items', cache['sources']['One Feed'])
        self.assertFalse(brief(found, self.room.run('plan'))['sources_needing_attention'])

    def test_rendered_only_source_is_reported_but_not_blocking(self):
        found = {'candidates': [], 'queued_total': 0, 'sources': [
            {'source':'Rockstar', 'status':'needs_rendered_discovery'}]}
        result = brief(found, self.room.run('plan'))
        self.assertTrue(result['idle'])
        self.assertEqual(result['sources_manual'], ['Rockstar'])
        self.assertEqual(result['sources_needing_attention'], [])

    def test_compact_plan_does_not_cap_new_work_at_two(self):
        self.assertNotIn('two', compact_plan(self.room.run('plan'))['next'])

    def test_cooldown_alone_does_not_keep_cycle_active(self):
        found = {'candidates': [], 'queued_total': 0, 'sources': [
            {'source':'retry', 'status':'cooldown', 'retry_after':NOW.isoformat()}]}
        result = brief(found, self.room.run('plan'))
        self.assertTrue(result['idle'])
        self.assertEqual(len(result['sources_waiting']), 1)

    def test_report_lists_only_issues_touched_today(self):
        summary = self.room.root/'summary.md'
        summary.write_text('Draft summary')
        api = Mock(return_value=[])
        report(self.room, self.token, summary, api=api)
        self.assertIn('&since=', api.call_args_list[0].args[0])


if __name__ == '__main__':
    unittest.main()


class HeadlessHelperTests(unittest.TestCase):
    CONFIG = {'sources': [{'name': 'Blocked', 'url': 'https://www.blocked.example/', 'access': {'status': 'policy_blocked'}},
                          {'name': 'Open', 'url': 'https://open.example/'}]}

    def test_read_article_refuses_policy_blocked_sources_without_fetching(self):
        from newsroom_commands import read_article
        get = Mock(side_effect=AssertionError('Must not fetch'))
        result = read_article('https://blocked.example/story', self.CONFIG, {}, get)
        self.assertEqual((result['ok'], result['status']), (False, 'policy_blocked'))
        recorded = {'sources': {'Open': {'status': 'policy_blocked'}}}
        self.assertFalse(read_article('https://open.example/a', self.CONFIG, recorded, get)['ok'])
        get.assert_not_called()

    def test_read_article_keeps_body_and_metadata_not_navigation(self):
        from newsroom_commands import read_article
        page = (b'<html><head><meta property="article:published_time" content="2026-11-15T10:00:00Z"></head><body>'
                b'<nav><p>Menu</p></nav><article><h1>Title</h1><p>First fact.</p><script>x()</script><p>Second.</p></article>'
                b'<footer><p>Footer</p></footer></body></html>')
        result = read_article('https://open.example/a', self.CONFIG, {}, Mock(return_value=page))
        self.assertTrue(result['ok'])
        self.assertEqual(result['meta']['article:published_time'], '2026-11-15T10:00:00Z')
        self.assertEqual(result['text'], 'Title\nFirst fact.\nSecond.')

    def test_verify_preview_checks_rendered_draft(self):
        from newsroom_commands import verify_preview
        draft = {'status': 'draft', 'title': "Oyun & Haber", 'preview': '/oyun?preview=1',
                 'cover': 'https://res.cloudinary.com/dr0lghkx2/image/upload/v1/arenaturka/astro/abc123.webp'}
        client = Mock(); client.get.return_value = (200, {'ok': True, 'draft': draft})
        page = ('<meta name="viewport" content="width=device-width"><meta name="robots" content="noindex,nofollow">'
                '<img data-image-role="hero" src="https://res.cloudinary.com/x/abc123.webp"><h1>Oyun &amp; Haber</h1><p>a</p><p>b</p><p>c</p>').encode()
        get = Mock(return_value=page)
        result = verify_preview(7, client, get, 'arena_admin=x')
        self.assertTrue(result['ok'], result)
        get.assert_called_once_with('https://arenaturka.com/oyun?preview=1', 'arena_admin=x')
        wrong = verify_preview(7, client, Mock(return_value=page.replace(b'abc123', b'other')), 'c')
        self.assertFalse(wrong['ok']); self.assertFalse(wrong['checks']['hero_is_saved_cover'])
        client.get.return_value = (401, {'ok': False})
        self.assertEqual(verify_preview(7, client, get, 'c')['status'], 'draft_unavailable')


class BatchRecordTests(unittest.TestCase):
    def test_batch_record_reports_each_item(self):
        import subprocess, sys, os
        tmp = tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        # Run the CLI against a private root by importing main with a patched ROOT.
        import newsroom
        room = newsroom.Newsroom(tmp.name)
        token = room.run('manual-start', manual_reason='t')['token']
        batch = Path(tmp.name) / 'batch.json'
        batch.write_text(json.dumps([{'event_key': 'r1', 'status': 'rejected', 'reason': 'liste'},
                                     {'event_key': 'r2', 'status': 'bogus', 'reason': 'x'}]))
        original = newsroom.Newsroom.__init__.__defaults__
        newsroom.Newsroom.__init__.__defaults__ = (Path(tmp.name),)
        self.addCleanup(setattr, newsroom.Newsroom.__init__, '__defaults__', original)
        argv = sys.argv; sys.argv = ['newsroom.py', 'record', '--token', token, '--event', str(batch)]
        self.addCleanup(setattr, sys, 'argv', argv)
        from io import StringIO
        from contextlib import redirect_stdout
        out = StringIO()
        with redirect_stdout(out):
            newsroom.main()
        result = json.loads(out.getvalue())
        self.assertFalse(result['ok'])
        self.assertEqual([r.get('ok') for r in result['results']], [True, False])
        self.assertEqual(room.run('status')['events']['r1']['status'], 'rejected')
