import importlib.util
import json
import tempfile
import unittest
from datetime import datetime, timezone, timedelta
from pathlib import Path

spec = importlib.util.spec_from_file_location('astro_status', Path(__file__).with_name('astro-status.py'))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

class DriveStatusTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.now = datetime(2026, 11, 3, 12, tzinfo=timezone.utc)
        self.stamp = self.now.isoformat()
        self.put('last-success', {'success_at':self.stamp, 'verified_at':self.stamp, 'snapshot':'a'*64})
        self.put('inventory', {'checked_at':self.stamp,'snapshots':[{'id':'a'*64,'time':self.stamp}]})
        self.put('last-check', {'success_at':self.stamp})
        self.put('last-drill', {'verified_at':self.stamp})
        for name in ('backup','check','drill'):self.put('failure-'+name, {'active':False})
    def put(self,name,value):
        (self.root/(name+'.json')).write_text(json.dumps(value))
    def status(self,**kw):return m.drive_backup_status(self.root,self.now,**{'timers':True,**kw})
    def test_verified_inventory_not_local_archive_count(self):
        self.put('offsite-backup-status',{'ok':True,'server_retained':0,'secret':'never-export'})
        result=self.status()
        self.assertEqual((result['state'],result['retained']),('ok',1))
        self.assertNotIn('never-export',json.dumps(result))
        self.assertNotIn('a'*64,json.dumps(result))
    def test_failure_disabled_and_overdue_cannot_report_healthy(self):
        self.assertEqual(self.status(timers=False)['state'],'warning')
        for name in ('backup','check','drill'):
            self.put('failure-'+name,{'active':True})
            self.assertEqual(self.status()['state'],'warning')
            self.put('failure-'+name,{'active':False})
        self.put('inventory',{'checked_at':(self.now-timedelta(hours=31)).isoformat(),'snapshots':[{'id':'a'*64,'time':self.stamp}]})
        self.assertEqual(self.status()['state'],'warning')
    def test_missing_corrupt_and_future_evidence_is_unknown(self):
        p=self.root/'inventory.json';p.unlink()
        self.assertEqual(self.status()['state'],'unknown')
        p.write_text('broken')
        self.assertEqual(self.status()['state'],'unknown')
        self.put('inventory',{'checked_at':(self.now+timedelta(hours=1)).isoformat(),'snapshots':[]})
        self.assertEqual(self.status()['state'],'unknown')
    def test_remote_missing_snapshot_and_overdue_drill(self):
        self.put('inventory',{'checked_at':self.stamp,'snapshots':[]})
        self.assertEqual(self.status()['state'],'warning')
        self.put('inventory',{'checked_at':self.stamp,'snapshots':[{'id':'a'*64,'time':self.stamp}]})
        self.put('last-drill',{'verified_at':(self.now-timedelta(days=36)).isoformat()})
        self.assertEqual(self.status()['state'],'warning')

class InventoryActionTests(unittest.TestCase):
    def test_status_action_only_reads_remote_metadata(self):
        from unittest.mock import patch, Mock
        spec = importlib.util.spec_from_file_location('drive_inventory', Path(__file__).with_name('drive-backup.py'))
        backup = importlib.util.module_from_spec(spec);spec.loader.exec_module(backup)
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory);repo=Mock();repo.cache=root/'absent-cache'
            repo.verified.return_value=[{'id':'a'*64,'time':'2026-11-03T06:00:00Z','secret':'not-public'}]
            with patch.object(backup,'STATE',root), patch.object(backup,'Repository',return_value=repo), patch.object(backup,'run',return_value=b'tmpfs'), patch('sys.argv',['drive-backup','status']):
                backup.main()
            repo.check_identity.assert_called_once()
            repo.call.assert_not_called()
            repo.apply_retention.assert_not_called()
            result=json.loads((root/'inventory.json').read_text())
            self.assertEqual(result['snapshots'],[{'id':'a'*64,'time':'2026-11-03T06:00:00Z'}])
            self.assertFalse((root/'last-success.json').exists())



class CpuStatusTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name) / 'cpu.json'

    def test_counters_exclude_idle_and_iowait(self):
        total, idle = m.read_cpu_counters('cpu  10 0 10 70 10 0 0 0 0 0\ncpu0 1 1 1 1')
        self.assertEqual((total, idle), (100, 80))
        self.assertEqual(m.read_cpu_counters('cpu 1 2 3 4')[0], 10)
        with self.assertRaises(ValueError):
            m.read_cpu_counters('intr 1 2 3')

    def test_first_run_stores_baseline_then_reports_usage(self):
        self.assertIsNone(m.cpu_status(self.path, 1000, (1000, 900)))
        result = m.cpu_status(self.path, 1060, (1200, 1000))
        self.assertEqual(result['percent'], 50.0)
        self.assertEqual((result['average1h'], result['peak24h'], result['samples']), (50.0, 50.0, 1))
        self.assertEqual(oct(self.path.stat().st_mode & 0o777), '0o600')

    def test_gap_reset_and_bad_state_never_create_false_samples(self):
        m.cpu_status(self.path, 1000, (1000, 900))
        self.assertIsNone(m.cpu_status(self.path, 2000, (1200, 1000)))   # long gap
        self.assertIsNone(m.cpu_status(self.path, 2060, (100, 50)))      # counters reset
        self.path.write_text('{"samples":[["x",1],[1,2,3],[1,true]],"last":[]}')
        self.assertIsNone(m.cpu_status(self.path, 3000, (500, 400)))
        self.path.write_text('not json')
        self.assertIsNone(m.cpu_status(self.path, 3060, (500, 400)))

    def test_window_average_peak_and_pruning(self):
        old = 100000
        self.path.write_text(json.dumps({'last': {'at': old, 'total': 0, 'idle': 0},
            'samples': [[old - 90000, 99.0], [old - 7200, 80.0], [old - 600, 20.0]]}))
        result = m.cpu_status(self.path, old + 60, (1000, 900))   # 10% sample
        self.assertEqual(result['samples'], 3)                    # 25h-old sample pruned
        self.assertEqual((result['average1h'], result['peak1h']), (15.0, 20.0))
        self.assertEqual((result['average24h'], result['peak24h']), (36.7, 80.0))

    def test_unwritable_history_still_reports(self):
        m.cpu_status(self.path, 1000, (1000, 900))
        broken = Path(self.temp.name) / 'missing' / 'cpu.json'
        self.assertIsNone(m.cpu_status(broken, 1060, (1200, 1000)))

if __name__=='__main__':unittest.main()
