import tempfile
import unittest
from datetime import datetime
from zoneinfo import ZoneInfo
from newsroom import Newsroom, LEASE

class NewsroomTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.room=Newsroom(self.tmp.name)
        self.now=datetime(2026,10,20,11,tzinfo=ZoneInfo('Europe/Istanbul')).timestamp()
        self.token=self.room.run('start',now=self.now)['token']
    def test_schedule_runs_at_8_and_skips_9(self):
        day=lambda h: datetime(2026,10,21,h,tzinfo=ZoneInfo('Europe/Istanbul')).timestamp()
        with tempfile.TemporaryDirectory() as tmp:
            room=Newsroom(tmp)
            self.assertEqual(room.run('start',now=day(7))['status'],'outside_schedule')
            self.assertEqual(room.run('start',now=day(9))['status'],'outside_schedule')
            first=room.run('start',now=day(8))
            self.assertEqual(first['status'],'started')
            room.run('complete',first['token'],now=day(8)+60)
            self.assertEqual(room.run('start',now=day(10))['status'],'started')
    def test_overlap_and_expired_owner(self):
        self.assertEqual(self.room.run('start',now=self.now+1)['status'],'busy')
        self.room.run('start',now=self.now+LEASE+1)
        with self.assertRaises(ValueError): self.room.run('renew',self.token,now=self.now+LEASE+2)
    def test_hourly_completion_does_not_close_day(self):
        self.room.run('complete',self.token,now=self.now+1)
        self.assertEqual(self.room.run('start',now=self.now+2)['status'],'completed')
        self.assertEqual(self.room.run('start',now=self.now+3600)['status'],'started')
    def test_uncertain_save_requires_reconciliation(self):
        event={'event_key':'gta6:announcement:one','status':'save_intent','reason':'Verified announcement'}
        self.room.run('record',self.token,event,now=self.now+1)
        with self.assertRaises(ValueError): self.room.run('record',self.token,{**event,'status':'selected'},now=self.now+2)
        receipt={**event,'status':'draft','cms_id':42,'verified_at':'2026-10-20T11:01:00+03:00','verification_evidence':'editor reread','reconciliation_evidence':'matched slug and content'}
        self.room.run('record',self.token,receipt,now=self.now+3)
        with self.assertRaises(ValueError): self.room.run('record',self.token,{**receipt,'cms_id':43},now=self.now+4)
    def test_publication_survives_new_day(self):
        event={'event_key':'one','status':'published','reason':'reviewed','cms_id':42,'url':'https://arenaturka.com/example','verified_at':'now','verification_evidence':'live page checked'}
        # A historical receipt from the old publication workflow is immutable.
        with self.room.locked() as state:
            state['events']['one'] = event
        token=self.room.run('start',now=self.now+86400)['token']
        with self.assertRaises(ValueError): self.room.run('record',token,{**event,'status':'selected'},now=self.now+86401)
    def test_publication_intent_is_recordable_but_receipt_needs_verification(self):
        self.room.run('record',self.token,{'event_key':'new','status':'publish_intent','reason':'ok'},now=self.now+1)
        with self.assertRaises(ValueError):
            self.room.run('record',self.token,{'event_key':'new2','status':'published','reason':'no receipt'},now=self.now+1)
    def test_uncertain_write_blocks_completion(self):
        self.room.run('record',self.token,{'event_key':'one','status':'save_intent','reason':'save'},now=self.now+1)
        with self.assertRaises(ValueError): self.room.run('complete',self.token,now=self.now+2)
    def test_corruption_fails_closed(self):
        (self.room.root/'state.json').write_text('{')
        with self.assertRaises(ValueError): self.room.run('start',now=self.now+3600)
    def test_manual_start_preserves_schedule_lease_and_receipts(self):
        evening=self.now+9*3600
        self.assertEqual(self.room.run('start',now=evening)['status'],'outside_schedule')
        with self.assertRaises(ValueError): self.room.run('manual-start',now=evening)
        result=self.room.run('manual-start',now=evening,manual_reason='User: Devam et')
        self.assertEqual(result['status'],'started')
        self.assertIn('-manual-',result['slot'])
        self.assertEqual(self.room.run('manual-start',now=evening+1,manual_reason='User request')['status'],'busy')
        with self.assertRaises(ValueError): self.room.run('renew',self.token,now=evening+2)
        self.room.run('record',result['token'],{'event_key':'manual-event','status':'pending','reason':'Needs source'},now=evening+3)
        self.room.run('complete',result['token'],now=evening+4)
        state=self.room.run('status',now=evening+5)
        self.assertEqual(state['cycles'][result['slot']]['trigger'],'explicit_user')
        self.assertEqual(state['events']['manual-event']['status'],'pending')
    def test_failed_cycle_can_resume_and_outside_schedule_cannot_start(self):
        self.room.run('fail',self.token,now=self.now+1,reason='CMS session expired')
        failed=[c for c in self.room.run('status')['cycles'].values() if c['status']=='failed']
        self.assertEqual(failed[0]['reason'],'CMS session expired')
        self.assertEqual(self.room.run('start',now=self.now+2)['status'],'started')
        self.assertEqual(self.room.run('start',now=self.now+8*3600)['status'],'outside_schedule')
    def test_fail_without_reason_keeps_cycle_running(self):
        for reason in (None,'  '):
            with self.assertRaisesRegex(ValueError,'reason'):
                self.room.run('fail',self.token,now=self.now+1,reason=reason)
        self.assertEqual(self.room.run('status')['lease']['token'],self.token)

if __name__=='__main__': unittest.main()
