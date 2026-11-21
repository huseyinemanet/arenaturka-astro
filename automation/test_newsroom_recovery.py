import json
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo
from newsroom import Newsroom, LEASE


class RecoveryTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.room = Newsroom(self.tmp.name)
        self.now = datetime(2026,10,26,11,tzinfo=ZoneInfo('Europe/Istanbul')).timestamp()
        self.token = self.room.run('start',now=self.now)['token']
        self.artifact = Path(self.tmp.name)/'evidence.json'
        self.artifact.write_text('actual saved evidence')

    def record(self, key, **fields):
        return self.room.run('record',self.token,{'event_key':key,'status':'pending','reason':'topic-specific evidence',**fields},now=self.now+1)

    def test_blocked_source_does_not_stop_other_events_or_advance_its_clock(self):
        self.room.run('source',self.token,{'source':'IGN','status':'policy_blocked','reason':'site policy','artifact':str(self.artifact)},now=self.now+2)
        self.record('blocked',blocker='policy_blocked')
        self.record('ready')
        plan = self.room.run('plan',now=self.now+3)
        self.assertEqual([x['event_key'] for x in plan['resume']],['ready'])
        self.assertEqual(plan['waiting'][0]['event_key'],'blocked')
        self.assertFalse(plan['global_blocked'])
        self.assertNotIn('covered_through',plan['sources']['IGN'])
        with self.assertRaises(KeyError):
            self.room.run('source',self.token,{'source':'IGN','status':'ok','reason':'retry without policy change','artifact':str(self.artifact),'window_covered':True,'covered_through':'2026-10-26T11:00:00+03:00'},now=self.now+4)

    def test_progress_survives_restart_and_new_day_without_reupload(self):
        self.record('story',author={'id':6,'name':'Knorik'})
        for stage in ('research','media'):
            self.room.run('checkpoint',self.token,{'event_key':'story','stage':stage,'artifact':str(self.artifact),'reason':'read source and verified media'},now=self.now+2)
        restarted=Newsroom(self.tmp.name)
        new = restarted.run('start',now=self.now+86400)
        self.assertTrue(new['first_daily_start'])
        job=restarted.run('plan',now=self.now+86400)['resume'][0]
        self.assertEqual(job['valid_stages'],['research','media'])
        self.assertEqual(job['next_action'],'prepared')
        self.assertEqual(restarted.run('status')['events']['story']['author']['id'],6)

    def test_changed_artifact_invalidates_review_and_all_dependent_stages(self):
        self.record('story')
        for stage in ('research','media','prepared','reviewed'):
            self.room.run('checkpoint',self.token,{'event_key':'story','stage':stage,'artifact':str(self.artifact),'reason':'verified'},now=self.now+2)
        self.artifact.write_text('changed source')
        plan=self.room.run('plan',now=self.now+3)
        self.assertEqual(plan['resume'][0]['next_action'],'research')
        self.room.run('checkpoint',self.token,{'event_key':'story','stage':'research','artifact':str(self.artifact),'reason':'reread changed source'},now=self.now+4)
        self.assertEqual(list(self.room.run('status')['events']['story']['progress']),['research'])

    def test_uncertain_save_is_reconciled_not_recreated_while_other_work_continues(self):
        self.record('uncertain',status='save_intent',author={'id':6})
        self.record('independent')
        plan=self.room.run('plan',now=self.now+2)
        self.assertEqual(plan['reconcile'][0]['next_action'],'reconcile_in_CMS_never_create_again')
        self.assertEqual(plan['resume'][0]['event_key'],'independent')
        with self.assertRaises(ValueError):
            self.room.run('checkpoint',self.token,{'event_key':'uncertain','stage':'saved','artifact':str(self.artifact),'reason':'cannot skip receipt'},now=self.now+3)

    def test_early_trigger_exits_without_wait_and_11_starts(self):
        room=Newsroom(Path(self.tmp.name)/'early')
        early=self.now-3*3600-3*60
        result=room.run('start',now=early)
        self.assertEqual(result['status'],'outside_schedule')
        self.assertNotIn('wait_seconds',result)
        self.assertNotIn('next_start_at',result)
        self.assertEqual(room.run('start',now=self.now)['status'],'started')

    def test_completed_exits_without_wait_or_reopening(self):
        self.room.run('complete',self.token,now=self.now+1)
        result=self.room.run('start',now=self.now+59*60)
        self.assertEqual(result['status'],'completed')
        self.assertNotIn('next_start_at',result)
        self.assertEqual(self.room.run('start',now=self.now+3600)['status'],'started')

    def test_expired_attempt_history_and_new_day_survive(self):
        restarted=self.room.run('start',now=self.now+LEASE+1)
        cycle=self.room.run('status')['cycles']['2026-10-26T11']
        self.assertEqual(cycle['attempts'][0]['status'],'interrupted')
        self.assertEqual(cycle['attempts'][0]['reason'],'ownership_expired')
        with self.assertRaises(ValueError): self.room.run('renew',self.token,now=self.now+LEASE+2)
        self.assertEqual(restarted['status'],'started')

    def test_only_successful_source_advances_its_own_watermark(self):
        item={'source':'Steam','status':'ok','reason':'whole date window read','artifact':str(self.artifact),'window_covered':True,'covered_through':'2026-10-26T11:00:00+03:00'}
        self.room.run('source',self.token,item,now=self.now+1)
        self.room.run('source',self.token,{**item,'status':'transient','reason':'timeout'},now=self.now+2)
        result=self.room.run('plan',now=self.now+3)['sources']['Steam']
        self.assertEqual(result['covered_through'],'2026-10-26T11:00:00+03:00')
        with self.assertRaises(ValueError): self.room.run('source',self.token,{**item,'window_covered':False},now=self.now+4)

    def test_one_quarantined_tab_leaves_capacity_but_three_do_not(self):
        page={'browser_id':'2','tab_id':'3','owned':True,'quarantined':True,'ownership_evidence':str(self.artifact),'close_failure_evidence':str(self.artifact)}
        item={'artifact':str(self.artifact),'pages':[page],'browser_available':True}
        result=self.room.run('resources',self.token,item,now=self.now+1)
        self.assertTrue(result['can_open_one_work_tab'])
        self.assertEqual(result['remaining_capacity'],2)
        after_restart=Newsroom(self.tmp.name).run('plan',now=self.now+2)
        self.assertEqual(after_restart['last_browser_resources']['pages'][0]['tab_id'],'3')
        self.assertTrue(after_restart['browser_inventory_must_be_refreshed'])
        result=self.room.run('resources',self.token,{**item,'pages':[dict(page,tab_id=str(i)) for i in range(3)]},now=self.now+2)
        self.assertFalse(result['can_open_one_work_tab'])
        with self.assertRaises(ValueError): self.room.run('resources',self.token,{**item,'pages':[{**page,'owned':False}]},now=self.now+3)

    def test_failed_transaction_never_partially_rewrites_state(self):
        before=(self.room.root/'state.json').read_bytes()
        with self.assertRaises(ValueError): self.room.run('source',self.token,{'source':'one','status':'ok','reason':'bad','artifact':str(self.artifact),'window_covered':True,'covered_through':'2026-10-30T11:00:00+03:00'},now=self.now+1)
        self.assertEqual((self.room.root/'state.json').read_bytes(),before)

    def test_legacy_blockers_are_preserved_until_explicitly_cleared(self):
        self.record('old',outcome='external_policy_block')
        self.assertEqual(len(self.room.run('plan',now=self.now+1)['waiting']),1)
        self.record('old',blocker=None,reason='Actual policy change independently verified')
        self.assertEqual(len(self.room.run('plan',now=self.now+2)['resume']),1)

    def test_transient_event_and_source_cooldown(self):
        self.record('later',blocker='transient',retry_after='2026-10-26T12:00:00+03:00')
        self.assertEqual(len(self.room.run('plan',now=self.now+2)['waiting']),1)
        self.assertEqual(len(self.room.run('plan',now=self.now+3600)['resume']),1)
        with self.assertRaises(ValueError):self.record('bad',blocker='transient',retry_after='2026-10-26T12:00:00')
        self.room.run('source',self.token,{'source':'Steam','status':'transient','reason':'one retry failed','artifact':str(self.artifact)},now=self.now+1)
        self.assertEqual(self.room.run('plan',now=self.now+2)['source_waiting'],['Steam'])
        self.assertEqual(self.room.run('plan',now=self.now+3602)['source_resume'],['Steam'])

    def test_full_text_required_source_cools_down_then_resumes(self):
        self.room.run('source',self.token,{'source':'VGC','status':'full_text_required','reason':'list unreadable','artifact':str(self.artifact)},now=self.now+1)
        self.assertEqual(self.room.run('plan',now=self.now+2)['source_waiting'],['VGC'])
        self.assertEqual(self.room.run('plan',now=self.now+3602)['source_resume'],['VGC'])


if __name__=='__main__': unittest.main()
