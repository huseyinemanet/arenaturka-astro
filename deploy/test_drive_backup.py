import importlib.util
import json
import io
from contextlib import redirect_stdout, nullcontext
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import tempfile
import unittest
from unittest.mock import patch, Mock

spec = importlib.util.spec_from_file_location('drive_backup', Path(__file__).with_name('drive-backup.py'))
b = importlib.util.module_from_spec(spec)
spec.loader.exec_module(b)


def fixture(root):
    data = root / 'app/data'
    (data / 'media').mkdir(parents=True)
    (data / 'media/a.txt').write_text('test image')
    with b.connection(data / 'arena.sqlite') as db:
        db.execute('CREATE TABLE media(filename TEXT,sha256 TEXT)')
        db.execute('INSERT INTO media VALUES(?,?)', ('a.txt', b.sha(data / 'media/a.txt')))
        for table in ('posts', 'comments', 'guest_comments', 'members', 'categories', 'tags'):
            db.execute('CREATE TABLE ' + table + '(id INTEGER PRIMARY KEY)')
            db.execute('INSERT INTO ' + table + ' VALUES(1)')
    (root / 'private.env').write_text('TEST_ONLY=example')
    (root / 'private.env').chmod(0o600)
    b.atomic_json(root / 'backup-manifest.json', {'format': b.TAG, 'created_at': b.now().isoformat(),
                                               'entries': b.entries(root),
                                               'counts': {t: 1 for t in ('posts', 'comments', 'guest_comments', 'members', 'categories', 'tags')}})
    return b.verify(root)


class CapacityTests(unittest.TestCase):
    def capacity(self, free, available, fs=b'tmpfs'):
        with patch.object(b, 'run', side_effect=[fs, b'1422720852']), \
             patch.object(b.shutil, 'disk_usage', return_value=Mock(free=free)), \
             patch.object(Path, 'read_text', return_value=f'MemAvailable: {available // 1024} kB'), \
             redirect_stdout(io.StringIO()):
            b.reserve_ram()

    def test_current_data_fits_dedicated_mount(self):
        self.capacity(2304 * 1024**2, 2800 * 1024**2)

    def test_old_shm_limit_is_rejected(self):
        with self.assertRaisesRegex(b.BackupError, 'insufficient_ram'):
            self.capacity(2002710528, 2800 * 1024**2)

    def test_host_headroom_still_required(self):
        with self.assertRaisesRegex(b.BackupError, 'insufficient_ram'):
            self.capacity(2304 * 1024**2, 2000 * 1024**2)

    def test_disk_staging_is_rejected(self):
        with self.assertRaisesRegex(b.BackupError, 'ram_mount_required'):
            self.capacity(2304 * 1024**2, 2800 * 1024**2, b'ext4')


class VerificationTests(unittest.TestCase):
    def test_notification_failure_does_not_log_provider_details(self):
        with tempfile.TemporaryDirectory() as d, patch.object(b, 'STATE', Path(d)), patch('sys.argv', ['backup', 'watch']), patch.object(b, 'watch', side_effect=RuntimeError('private-provider-detail')):
            output = io.StringIO()
            with redirect_stdout(output), self.assertRaises(SystemExit) as result:
                b.main()
            self.assertEqual(result.exception.code, 1)
            self.assertNotIn('private-provider-detail', output.getvalue())
            self.assertIn('notification_failed', output.getvalue())

    def test_ram_copy_keeps_process_ownership_and_records_original(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d); source = root/'source'; source.write_text('data'); source.chmod(0o640)
            target = root/'stage/file'; owners = {}
            with patch.object(b.os, 'chown') as chown:
                b.copy_item(source, target, owners, root/'stage')
            chown.assert_not_called()
            self.assertEqual(target.stat().st_uid, os.getuid())
            self.assertEqual(owners['file'], {'uid':source.stat().st_uid,'gid':source.stat().st_gid})
            self.assertEqual(target.stat().st_mode & 0o777, 0o640)

    def test_full_manifest_and_database(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            self.assertGreater(fixture(root)['files'], 3)
            (root / 'private.env').write_text('tampered')
            with self.assertRaisesRegex(b.BackupError, 'manifest_mismatch'):
                b.verify(root)

    def test_repeated_verification_never_creates_wal_sidecars(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d); fixture(root)
            with b.connection(root/'app/data/arena.sqlite') as db:
                db.execute('PRAGMA journal_mode=WAL')
            manifest = b.read_json(root/'backup-manifest.json')
            manifest['entries'] = b.entries(root)
            b.atomic_json(root/'backup-manifest.json', manifest)
            b.verify(root); b.verify(root)
            self.assertFalse((root/'app/data/arena.sqlite-wal').exists())
            self.assertFalse((root/'app/data/arena.sqlite-shm').exists())

    def test_missing_file(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d); fixture(root)
            (root / 'app/data/media/a.txt').unlink()
            with self.assertRaisesRegex(b.BackupError, 'manifest_files'):
                b.verify(root)

    def test_media_reference_mismatch(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d); fixture(root)
            with b.connection(root / 'app/data/arena.sqlite') as db:
                db.execute("UPDATE media SET sha256='bad'")
            m=b.read_json(root/'backup-manifest.json');m['entries']=b.entries(root)
            b.atomic_json(root/'backup-manifest.json',m)
            with self.assertRaisesRegex(b.BackupError, 'media_integrity'):
                b.verify(root)

    def test_online_sqlite_copy_with_wal(self):
        with tempfile.TemporaryDirectory() as d:
            source=Path(d)/'live.sqlite'; target=Path(d)/'copy.sqlite'
            with b.connection(source) as db:
                db.execute('PRAGMA journal_mode=WAL')
                db.execute('CREATE TABLE test(value TEXT)');db.execute("INSERT INTO test VALUES('committed')");db.commit()
                db.execute("INSERT INTO test VALUES('uncommitted')")
                b.sqlite_copy(source,target)
                with b.connection(target) as copy:
                    self.assertEqual(copy.execute('SELECT value FROM test').fetchall(), [('committed',)])
                    self.assertEqual(copy.execute('PRAGMA journal_mode').fetchone()[0], 'delete')
                    self.assertEqual(target.stat().st_mode & 0o777, source.stat().st_mode & 0o777)

    def test_retention_local_dates_and_failures(self):
        snapshots=[{'hostname':b.HOST,'tags':[b.TAG,'verified'],'id':str(i),'time':f'2026-10-{i:02d}T01:00:00Z'} for i in range(1,10)]
        snapshots += [{'hostname':b.HOST,'tags':[b.TAG,'pending'],'id':'failed','time':'2026-10-10T01:00:00Z'},
                      {'hostname':'other','tags':[b.TAG,'verified'],'id':'other','time':'2026-10-10T01:00:00Z'},
                      {'hostname':b.HOST,'tags':[b.TAG,'verified'],'id':'duplicate','time':'2026-10-09T02:00:00Z'}]
        keep,remove=b.retention_ids(snapshots)
        self.assertEqual(len(keep),7);self.assertEqual(set(remove),{'1','2','9'})
        self.assertEqual(b.day('2026-10-09T22:00:00Z'),'2026-10-10')

    def test_only_dead_local_locks_are_cleaned_without_force(self):
        for host, alive, should_unlock in ((b.socket.gethostname(), False, True), (b.socket.gethostname(), True, False), ('another-host', False, False)):
            repo = object.__new__(b.Repository)
            repo.call = Mock(side_effect=[b'abc\n', json.dumps({'hostname':host,'uid':os.geteuid(),'pid':12345}).encode(), b''])
            with patch.object(b.os, 'kill', side_effect=None if alive else ProcessLookupError()):
                repo.clear_dead_local_locks()
            calls = [c.args for c in repo.call.call_args_list]
            self.assertEqual(('unlock',) in calls, should_unlock)
            self.assertFalse(any('--remove-all' in c for c in calls))

    def test_root_uid_omitted_by_restic_json(self):
        repo = object.__new__(b.Repository)
        repo.call = Mock(side_effect=[b'abc\n', json.dumps({'hostname':b.socket.gethostname(),'pid':12345}).encode(), b''])
        with patch.object(b.os, 'geteuid', return_value=0), patch.object(b.os, 'kill', side_effect=ProcessLookupError()):
            repo.clear_dead_local_locks()
        self.assertEqual(repo.call.call_args.args, ('unlock',))

    def test_wrong_repository_prevents_deletion(self):
        repo=object.__new__(b.Repository);repo.settings={'repository_id':'expected'}
        repo.call=Mock(return_value=b'{"id":"wrong"}')
        with self.assertRaisesRegex(b.BackupError,'identity'):
            repo.apply_retention()
        self.assertEqual(repo.call.call_args_list[0].args,('cat','config'))
        self.assertEqual(repo.call.call_count,1)

    def test_alert_delivery_retried_and_recovery_once(self):
        with tempfile.TemporaryDirectory() as d, patch.object(b,'STATE',Path(d)), patch.object(b,'notify') as send:
            send.side_effect=RuntimeError('offline')
            with self.assertRaises(RuntimeError):b.alert('failed')
            self.assertFalse(b.read_json(Path(d)/'alert.json')['sent'])
            send.side_effect=None;b.alert('failed');b.alert('failed')
            self.assertEqual(send.call_count,2)
            b.atomic_json(Path(d)/'last-success.json',{'success_at':b.now().isoformat()})
            b.watch();b.watch();self.assertEqual(send.call_count,3)


class BoundedVerificationTests(unittest.TestCase):
    def test_downloaded_records_validate_database_and_media(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d); expected=fixture(root)
            manifest=b.read_json(root/'backup-manifest.json')
            self.assertEqual(b.verify_records(b.entries(root),manifest,root/'app/data/arena.sqlite'),expected)
            (root/'app/data/media/a.txt').write_text('corrupt')
            with self.assertRaisesRegex(b.BackupError,'manifest_mismatch'):
                b.verify_records(b.entries(root),manifest,root/'app/data/arena.sqlite')

    def test_batches_bound_bytes_and_preserve_empty_directories(self):
        expected={'app':{'type':'directory'},'app/a':{'type':'file','size':80},'app/b':{'type':'file','size':60},'empty':{'type':'directory'},'link':{'type':'symlink'}}
        batches=list(b.restore_batches(expected,limit=100))
        self.assertEqual(batches,[['app/a'],['app/b','empty','link']])
        with self.assertRaisesRegex(b.BackupError,'restore_file_too_large'):
            list(b.restore_batches({'large':{'type':'file','size':513*1024**2}}))

    def test_cleanup_refuses_mounted_tree(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)/'stage';root.mkdir();(root/'keep').write_text('untouched')
            with patch.object(Path,'is_mount',return_value=True):
                with self.assertRaisesRegex(b.BackupError,'staging_still_mounted'):b.remove_staging(root)
            self.assertEqual((root/'keep').read_text(),'untouched')

    def test_cleanup_refuses_same_filesystem_bind_mount(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)/'stage';root.mkdir();media=root/'media';media.mkdir()
            (media/'keep').write_text('untouched')
            with patch.object(b,'mount_paths',return_value={media}), patch.object(Path,'is_mount',return_value=False):
                self.assertTrue(b.is_mounted(media))
                with self.assertRaisesRegex(b.BackupError,'staging_still_mounted'):b.remove_staging(root)
            self.assertEqual((media/'keep').read_text(),'untouched')

    def test_retry_cleanup_preserves_media(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);fixture(root);b.clear_staging(root)
            self.assertEqual((root/'app/data/media/a.txt').read_text(),'test image')
            self.assertFalse((root/'app/data/arena.sqlite').exists())

    def test_mount_is_read_only_and_unmounted_on_error(self):
        with tempfile.TemporaryDirectory() as d:
            app=Path(d)/'source';(app/'data/media').mkdir(parents=True)
            with patch.object(b,'APP',app),patch.object(b,'run') as run:
                with self.assertRaisesRegex(RuntimeError,'test'):
                    with b.mounted_media(Path(d)/'stage'):raise RuntimeError('test')
            self.assertEqual(run.call_args_list[1].args[0][2],'remount,bind,ro,nosuid,nodev,noexec')
            self.assertEqual(run.call_args_list[-1].args[0][0],'umount')

    def test_explicit_git_trust_does_not_require_home_or_wildcard(self):
        command=b.git_command(b.APP,'rev-parse','HEAD')
        self.assertEqual(command,['git','-c','safe.directory='+str(b.APP),'-C',b.APP,'rev-parse','HEAD'])
        self.assertNotIn('safe.directory=*',command)

    def test_media_size_does_not_enter_ram_reservation(self):
        with patch.object(b,'run',side_effect=[b'tmpfs',b'300000000']) as run, patch.object(b.shutil,'disk_usage',return_value=Mock(free=1200*1024**2)), patch.object(Path,'read_text',return_value='MemAvailable: 1300000 kB'), redirect_stdout(io.StringIO()):
            b.reserve_ram()
            self.assertIn('--exclude=media',run.call_args.args[0])


@unittest.skipUnless(shutil.which('restic'), 'restic required for real repository tests')
class RepositoryTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name);self.config=self.root/'config';self.config.mkdir()
        (self.config/'password').write_text('synthetic-test-password')
        self.env={**os.environ,'RESTIC_PASSWORD_FILE':str(self.config/'password'),'RESTIC_REPOSITORY':str(self.root/'repo')}
        subprocess.run(['restic','init'],env=self.env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=True)
        cfg=json.loads(subprocess.check_output(['restic','cat','config'],env=self.env,stderr=subprocess.DEVNULL))
        b.atomic_json(self.config/'repository.json',{'repository':str(self.root/'repo'),'repository_id':cfg['id']})
        mount_patch = patch.object(b, 'mounted_media', side_effect=lambda root: nullcontext())
        mount_patch.start(); self.addCleanup(mount_patch.stop)
        self.repo=b.Repository(self.config)
        self.staging=self.root/'staging';self.staging.mkdir()
        # The release runner owns the real deployment lock while running tests.
        lock_patch = patch.object(b, 'DEPLOY_LOCK', self.root/'deployment.lock')
        lock_patch.start(); self.addCleanup(lock_patch.stop)

    def test_eighth_day_prunes_only_old_verified_and_pending(self):
        data=self.root/'recovery';fixture(data)
        for i in range(1,9):
            self.repo.call('backup','--host',b.HOST,'--tag',b.TAG,'--tag','verified','--time',f'2026-10-{i:02d} 03:00:00','recovery',cwd=self.root)
        self.repo.call('backup','--host',b.HOST,'--tag',b.TAG,'--tag','pending','recovery',cwd=self.root)
        self.repo.apply_retention()
        snaps=self.repo.snapshots();self.assertEqual(len(snaps),7)
        self.assertTrue(all('verified' in s['tags'] for s in snaps))
        self.repo.call('check','--read-data')

    def test_bounded_restore_multiple_batches_and_literal_paths(self):
        root=self.root/'recovery'; fixture(root)
        (root/'empty').mkdir(); (root/'file[1]*?.txt').write_text('literal')
        (root/'link').symlink_to('private.env')
        m=b.read_json(root/'backup-manifest.json');m['entries']=b.entries(root);b.atomic_json(root/'backup-manifest.json',m)
        expected=b.verify(root)
        self.repo.call('backup','--host',b.HOST,'--tag',b.TAG,'recovery',cwd=self.root)
        sid=self.repo.snapshots()[0]['id']
        original=b.restore_batches
        with patch.object(b,'restore_batches',side_effect=lambda rows: original(rows,limit=100)):
            self.assertEqual(self.repo.verify_download(sid,self.root/'checked'),expected)
        self.assertEqual([p.name for p in (self.root/'checked').iterdir()],['arena.sqlite'])

    def test_bounded_restore_rejects_corrupt_missing_and_extra_files(self):
        for kind in ('corrupt','missing','extra'):
            with self.subTest(kind=kind):
                root=self.root/'recovery'
                if root.exists():shutil.rmtree(root)
                fixture(root)
                if kind=='corrupt':(root/'app/data/media/a.txt').write_text('bad image!')
                elif kind=='missing':(root/'app/data/media/a.txt').unlink()
                else:(root/'extra').write_text('unexpected')
                self.repo.call('backup','--host',b.HOST,'--tag',b.TAG,'--tag',kind,'recovery',cwd=self.root)
                sid=next(x['id'] for x in self.repo.snapshots() if kind in x['tags'])
                with self.assertRaises(b.BackupError):self.repo.verify_download(sid,self.root/('checked-'+kind))

    def test_backup_respects_an_existing_deployment_lock(self):
        with b.DEPLOY_LOCK.open('a') as lock:
            b.fcntl.flock(lock, b.fcntl.LOCK_EX | b.fcntl.LOCK_NB)
            with patch.object(b,'RAM',self.staging), patch.object(b,'reserve_ram'), patch.object(b,'prepare') as prepare:
                with self.assertRaises(BlockingIOError):
                    b.backup(self.repo)
                prepare.assert_not_called()

    def test_backup_roundtrip_and_same_day_idempotency(self):
        restore = self.repo.call

        def check_staging(*args, **kwargs):
            if args[0] == 'restore':
                self.assertEqual(list(self.staging.glob('run-*/recovery')), [])
            return restore(*args, **kwargs)

        with patch.object(self.repo, 'call', side_effect=check_staging):
            with patch.object(b,'RAM',self.staging), patch.object(b,'STATE',self.root/'state'), patch.object(b,'reserve_ram'), patch.object(b,'prepare',side_effect=fixture):
                first=b.backup(self.repo);second=b.backup(self.repo)
        self.assertEqual(first['snapshot'],second['snapshot']);self.assertTrue(second['unchanged'])
        self.assertEqual(len(self.repo.verified()),1)

    def test_recovery_backup_preserves_history_including_same_day(self):
        with patch.object(b, 'RAM', self.staging), patch.object(b, 'STATE', self.root/'state'), patch.object(b, 'reserve_ram'), patch.object(b, 'prepare', side_effect=fixture), patch.object(self.repo, 'apply_retention') as retention:
            first = b.backup(self.repo, preserve_history=True)
            second = b.backup(self.repo, preserve_history=True)
            self.assertEqual(first['snapshot'], second['snapshot'])
            retention.assert_not_called()
        self.repo.call('check', '--read-data')

    def test_failed_upload_never_promotes_or_prunes(self):
        for failure in ('quota_exceeded','connection_lost'):
            repo=Mock();repo.verified.return_value=[];repo.call.side_effect=b.BackupError(failure)
            with patch.object(b,'RAM',self.staging),patch.object(b,'reserve_ram'),patch.object(b,'prepare',side_effect=fixture):
                with self.assertRaises(b.BackupError):b.backup(repo)
            repo.promote.assert_not_called();repo.apply_retention.assert_not_called()
            self.assertEqual(list(self.staging.iterdir()),[])

    def test_corrupt_restore_or_interruption_preserves_verified(self):
        with patch.object(b,'RAM',self.staging),patch.object(b,'STATE',self.root/'state'),patch.object(b,'reserve_ram'),patch.object(b,'prepare',side_effect=fixture):
            for error in (b.BackupError('corrupt'),KeyboardInterrupt()):
                with patch.object(self.repo,'verify_download',side_effect=error),patch.object(b,'prepare',return_value={'files':0}) as prep:
                    prep.side_effect=lambda root: ((root/'dummy').write_text('incomplete'), {'files':0})[1]
                    with self.assertRaises(type(error)):b.backup(self.repo)
            self.assertEqual(len(self.repo.verified()),0)
            self.assertEqual(len(self.repo.snapshots()),2)
        self.assertEqual(list(self.staging.iterdir()),[])


if __name__=='__main__':unittest.main()
