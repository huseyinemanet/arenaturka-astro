import json
import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo
from newsroom import Newsroom
from newsroom_runtime import pending_slots, review_reason, cycle_summary
from newsroom_commands import shortlist

class RuntimeTests(unittest.TestCase):
    def setUp(self):
        self.date = datetime(2026,12,12,13,30,tzinfo=ZoneInfo('Europe/Istanbul'))

    def test_missing_slots_and_no_nine(self):
        slots = pending_slots({'cycles': {}}, self.date)
        self.assertIn('2026-12-12T08', slots)
        self.assertIn('2026-12-12T13', slots)
        self.assertNotIn('2026-12-12T09', slots)
        self.assertNotIn('2026-12-12T14', slots)

    def test_queued_slots_survive_next_night(self):
        self.assertIn('2026-12-01T08', pending_slots({'cycles':{},'catchup':['2026-12-01T08']},self.date))

    def test_current_slot_priority_and_exclusion(self):
        with tempfile.TemporaryDirectory() as d:
            room=Newsroom(d)
            result=room.run('scheduled-start',now=self.date.timestamp())
            self.assertEqual(result['slot'],'2026-12-12T13')
            self.assertEqual(room.run('scheduled-start',now=self.date.timestamp())['status'],'busy')

    def test_night_queues_but_never_starts(self):
        with tempfile.TemporaryDirectory() as d:
            room=Newsroom(d)
            self.assertEqual(room.run('scheduled-start',now=self.date.replace(hour=22).timestamp())['status'],'outside_schedule')
            self.assertTrue(room.run('status')['catchup'])

    def test_age_does_not_reset_and_uncertain_writes_exempt(self):
        event={'status':'pending','published_at':(self.date-timedelta(hours=73)).isoformat(),
               'updated_at':self.date.isoformat()}
        self.assertEqual(review_reason(event,self.date),'older_than_72_hours')
        self.assertIsNone(review_reason({**event,'status':'save_intent'},self.date))

    def test_balanced_shortlist_and_spare_capacity(self):
        items=[{'section':s,'source':s,'published_at':self.date.isoformat(),'url':s+str(i)}
               for s in ('oyun','teknoloji','otomobil','eglence') for i in range(8)]
        chosen=shortlist(items,{'sources':[]})
        from collections import Counter
        self.assertEqual(set(Counter(x['section'] for x in chosen).values()),{3})
        self.assertEqual(len(shortlist(items[:8],{'sources':[]})),8)

    def test_summary_counts_receipts_and_anonymous_proof(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);run=root/'runs'/'slot';run.mkdir(parents=True)
            state={'cycles':{'slot':{'new_work':['a','b','c','d','e'],'status':'completed'}},
                   'events':{k:{'status':'published','url':'https://arenaturka.com/'+k} for k in 'abcde'}}
            for key in 'abc':
                (run/('verify-anon-'+key+'.json')).write_text(json.dumps({'url':'https://arenaturka.com/'+key,
                    'status':200,'classification':'public_response','cookie_sent':False}))
            result=cycle_summary(state,root,'slot')
            self.assertEqual(result['published'],3)
            self.assertEqual(result['pending'],2)

    def test_transient_retries_exhaust_without_resetting_identity(self):
        with tempfile.TemporaryDirectory() as d:
            room=Newsroom(d);now=self.date.timestamp();token=room.run('start',now=now)['token']
            for i in range(4):
                room.run('record',token,{'event_key':'x','status':'pending','reason':'timeout','blocker':'transient'},now=now+i)
            e=room.run('status')['events']['x']
            self.assertEqual(e['retry_count'],4)
            self.assertEqual(e['review_reason'],'retry_exhausted')
            self.assertEqual(e['first_seen_at'],self.date.isoformat())
