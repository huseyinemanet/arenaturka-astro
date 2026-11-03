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
            with patch.object(backup,'STATE',root), patch.object(backup,'Repository',return_value=repo), patch('sys.argv',['drive-backup','status']):
                backup.main()
            repo.check_identity.assert_called_once()
            repo.call.assert_not_called()
            repo.apply_retention.assert_not_called()
            result=json.loads((root/'inventory.json').read_text())
            self.assertEqual(result['snapshots'],[{'id':'a'*64,'time':'2026-11-03T06:00:00Z'}])
            self.assertFalse((root/'last-success.json').exists())

if __name__=='__main__':unittest.main()
