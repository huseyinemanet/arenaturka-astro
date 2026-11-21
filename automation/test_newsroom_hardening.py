import json
from pathlib import Path
import tempfile
import unittest
import urllib.error
from datetime import datetime, timezone, timedelta
from unittest.mock import Mock
from zoneinfo import ZoneInfo
from newsroom import Newsroom, LEASE
from newsroom_commands import scan, shortlist
from newsroom_workflow import resume_plan

IST = ZoneInfo('Europe/Istanbul')
NOW = datetime(2026, 11, 20, 13, 5, tzinfo=IST)
FEED = b'<rss><channel><item><title>A</title><link>https://example.com/a</link><pubDate>Fri, 20 Nov 2026 09:00:00 GMT</pubDate></item></channel></rss>'


class HardeningTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.room = Newsroom(self.tmp.name)
        self.root = Path(self.tmp.name)
        self.now = NOW.timestamp()
        self.token = self.room.run('start', now=self.now)['token']

    def evidence(self, folder, name='e.json'):
        path = self.root/'runs'/folder/name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text('{}')
        return path

    # Denied sources are rechecked daily with the same method.
    def test_access_denial_is_retried_after_a_day(self):
        source = {'name': 'one', 'url': 'https://example.com', 'feed_url': 'https://example.com/feed'}
        now = NOW.astimezone(timezone.utc)
        denied = Mock(side_effect=urllib.error.HTTPError('https://example.com/feed', 403, 'Forbidden', {}, None))
        first = scan({'sources': [source]}, {}, {}, now, denied)['sources'][0]
        self.assertEqual(first['status'], 'access_denied')
        self.assertEqual(datetime.fromisoformat(first['retry_after']), now+timedelta(hours=24))
        cache = {'sources': {'one': first}}
        skip = Mock(side_effect=AssertionError('Must not fetch before the retry time'))
        self.assertEqual(scan({'sources': [source]}, {}, cache, now+timedelta(hours=1), skip)['sources'][0]['status'], 'access_denied')
        later = scan({'sources': [source]}, {}, cache, now+timedelta(hours=25), Mock(return_value=FEED))
        self.assertNotEqual(later['sources'][0]['status'], 'access_denied')

    def test_legacy_denial_without_date_is_rechecked_once(self):
        source = {'name': 'one', 'url': 'https://example.com', 'feed_url': 'https://example.com/feed'}
        cache = {'sources': {'one': {'source': 'one', 'status': 'access_denied'}}}
        get = Mock(return_value=FEED)
        scan({'sources': [source]}, {}, cache, NOW.astimezone(timezone.utc), get)
        get.assert_called_once()

    # Lease: every authenticated command keeps a working run alive.
    def test_authenticated_command_extends_lease(self):
        later = self.now + LEASE - 60
        self.room.run('record', self.token, {'event_key': 'a', 'status': 'pending', 'reason': 'needs source'}, now=later)
        self.assertEqual(self.room.run('status')['lease']['expires'], later+LEASE)
        # Past expiry nothing revives it.
        with self.assertRaisesRegex(ValueError, 'ownership'):
            self.room.run('renew', self.token, now=later+LEASE+1)

    def test_refused_command_does_not_extend_lease(self):
        before = self.room.run('status')['lease']['expires']
        with self.assertRaises(ValueError):
            self.room.run('record', self.token, {'event_key': 'a', 'status': 'bogus', 'reason': 'x'}, now=self.now+600)
        self.assertEqual(self.room.run('status')['lease']['expires'], before)

    def test_start_closes_every_stale_running_cycle(self):
        with self.room.locked() as state:
            state['cycles']['2026-10-21T16'] = {'status': 'running', 'started_at': '2026-10-21T16:00:00+03:00'}
            state['lease'] = None
        self.room.run('start', now=self.now+3600)
        cycles = self.room.run('status')['cycles']
        self.assertEqual(cycles['2026-10-21T16']['status'], 'interrupted')
        self.assertEqual(cycles['2026-11-20T13']['status'], 'interrupted')
        self.assertEqual(cycles['2026-11-20T14']['status'], 'running')

    # Schedule gaps are visible.
    def test_missed_slots_today_are_reported(self):
        plan = self.room.run('plan', now=self.now)
        self.assertEqual(plan['missed_slots_today'], ['09:00', '10:00', '11:00', '12:00'])
        evening = datetime(2026, 11, 20, 22, tzinfo=IST).timestamp()
        self.assertEqual(len(self.room.run('plan', now=evening)['missed_slots_today']), 9)

    # Archive: old finished work leaves the hot state, keys stay closed.
    def test_old_terminal_events_and_cycles_are_archived(self):
        with self.room.locked() as state:
            state['events']['old-draft'] = {'status': 'draft', 'updated_at': '2026-10-01T12:00:00+03:00', 'cms_id': 4}
            state['events']['old-pending'] = {'status': 'pending', 'updated_at': '2026-10-01T12:00:00+03:00'}
            state['events']['new-reject'] = {'status': 'rejected', 'updated_at': '2026-11-19T12:00:00+03:00'}
            state['cycles']['2026-10-01T12'] = {'status': 'failed', 'finished_at': '2026-10-01T12:30:00+03:00'}
        result = self.room.run('complete', self.token, now=self.now+60)
        self.assertEqual(result['archived'], {'events': 1, 'cycles': 1})
        state = self.room.run('status')
        self.assertEqual(set(state['events']), {'old-pending', 'new-reject'})
        self.assertEqual(state['archived_events'], {'old-draft': 'draft'})
        self.assertNotIn('2026-10-01T12', state['cycles'])
        self.assertIn('2026-11-20T13', state['cycles'])
        archived = json.loads((self.root/'archive'/'events-2026-10.json').read_text())
        self.assertEqual(archived['old-draft']['cms_id'], 4)
        self.assertIn('2026-10-01T12', json.loads((self.root/'archive'/'cycles-2026-10.json').read_text()))
        token = self.room.run('start', now=self.now+3600)['token']
        with self.assertRaisesRegex(ValueError, 'archived'):
            self.room.run('record', token, {'event_key': 'old-draft', 'status': 'selected', 'reason': 'again'}, now=self.now+3601)

    def test_archive_merge_is_idempotent(self):
        from newsroom_workflow import _merge_archive
        path = self.root/'archive'/'events-2026-10.json'
        _merge_archive(path, {'a': {'status': 'draft'}})
        _merge_archive(path, {'a': {'status': 'draft'}, 'b': {'status': 'rejected'}})
        self.assertEqual(json.loads(path.read_text()), {'a': {'status': 'draft'}, 'b': {'status': 'rejected'}})

    # Evidence retention.
    def test_prune_keeps_referenced_recent_and_active_evidence(self):
        old = self.evidence('2026-10-01T11')
        referenced = self.evidence('2026-10-01T12')
        recent = self.evidence('2026-11-10T11')
        active = self.evidence('2026-11-20T13')
        with self.room.locked() as state:
            state['events']['open'] = {'status': 'pending', 'progress': {'research': {'path': str(referenced)}}}
        dry = self.room.run('prune', now=self.now)
        self.assertEqual((dry['files'], dry['kept_referenced'], dry['apply']), (1, 1, False))
        self.assertTrue(old.exists())
        done = self.room.run('prune', now=self.now, apply=True)
        self.assertEqual((done['files'], done['folders_removed']), (1, 1))
        self.assertFalse(old.parent.exists())
        for path in (referenced, recent, active):
            self.assertTrue(path.exists())

    def test_complete_prunes_old_evidence_and_survives_prune_errors(self):
        old = self.evidence('2026-10-01T11')
        result = self.room.run('complete', self.token, now=self.now+60)
        self.assertEqual(result['pruned']['files'], 1)
        self.assertFalse(old.exists())
        import newsroom_workflow
        original = newsroom_workflow.prune_runs
        newsroom_workflow.prune_runs = Mock(side_effect=PermissionError('locked'))
        self.addCleanup(setattr, newsroom_workflow, 'prune_runs', original)
        token = self.room.run('start', now=self.now+3600)['token']
        result = self.room.run('complete', token, now=self.now+3660)
        self.assertIn('error', result['pruned'])
        self.assertEqual(self.room.run('status')['cycles']['2026-11-20T14']['status'], 'completed')

    # Candidate shortlist.
    def test_shortlist_rotates_sources_official_first(self):
        config = {'sources': [{'name': 'Busy', 'role': 'global'}, {'name': 'Quiet', 'role': 'global'},
                              {'name': 'Official', 'role': 'primary'}]}
        items = [{'url': f'b{i}', 'source': 'Busy', 'published_at': f'2026-11-20T10:{50-i:02d}:00+00:00'} for i in range(20)]
        items += [{'url': 'q0', 'source': 'Quiet', 'published_at': '2026-11-20T08:00:00+00:00'},
                  {'url': 'o0', 'source': 'Official', 'published_at': '2026-11-20T07:00:00+00:00'}]
        picked = [x['url'] for x in shortlist(items, config)]
        self.assertEqual(len(picked), 12)
        self.assertEqual(picked[:3], ['o0', 'b0', 'q0'])
        self.assertEqual(picked[3:5], ['b1', 'b2'])


if __name__ == '__main__':
    unittest.main()


class LightRunTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.room = Newsroom(self.tmp.name)

    def test_run_limits_are_chosen_at_start_and_enforced(self):
        started = self.room.run('start', now=NOW.timestamp(), limits={'new': 2, 'backlog': 0})
        self.assertEqual(started['limits'], {'new': 2, 'backlog': 0})
        token = started['token']
        for key in ('a', 'b'):
            self.room.run('record', token, {'event_key': key, 'status': 'selected', 'reason': 'x'}, now=NOW.timestamp()+1)
        with self.assertRaisesRegex(ValueError, 'limit'):
            self.room.run('record', token, {'event_key': 'c', 'status': 'selected', 'reason': 'x'}, now=NOW.timestamp()+1)
        from newsroom_workflow import compact_plan
        plan = compact_plan(self.room.run('plan', now=NOW.timestamp()+2))
        self.assertEqual((plan['limits'], plan['remaining']), ({'new': 2, 'backlog': 0}, {'new': 0, 'backlog': 0}))

    def test_limits_can_never_exceed_defaults(self):
        for limits in ({'new': 11}, {'backlog': 4}, {'new': -1}, {'other': 1}):
            with self.assertRaises(ValueError):
                self.room.run('start', now=NOW.timestamp(), limits=limits)

    def test_noise_titles_are_filtered_but_news_is_kept(self):
        from newsroom_commands import noise_title
        for title in ('10 Best Soulslikes With Fluid Movement', 'How to raid other players in ROB RUN', 'Best players for FC 27 Evolution',
                      'Weekend Discussion - November 14', 'Marvel Rivals event guide', 'All Heists Ranked in GTA Online', 'Annihilated review: chaos'):
            self.assertTrue(noise_title(title), title)
        for title in ('The Best Rainbow Six Game is Getting an Unexpected Sequel', "Xbox Insiders can finally move the 'Guide'",
                      'Wolfenstein 3 is in production at MachineGames', 'Super Meat Boy Again+ remakes the platformer'):
            self.assertFalse(noise_title(title), title)
