import hashlib,importlib.util,io,json,os,sqlite3,subprocess,sys,tarfile,tempfile,unittest
from pathlib import Path
from contextlib import closing
from unittest.mock import patch
spec=importlib.util.spec_from_file_location('local_sync',Path(__file__).with_name('sync-local-data.py'))
sync=importlib.util.module_from_spec(spec);spec.loader.exec_module(sync)

class LocalSyncTests(unittest.TestCase):
 def fixture(self,root):
  data=root/'data';(data/'media').mkdir(parents=True)
  image=b'local-image';(data/'media/cover.webp').write_bytes(image)
  with closing(sqlite3.connect(data/'arena.sqlite')) as db, db:
   db.executescript('CREATE TABLE posts(id INTEGER PRIMARY KEY,title TEXT);INSERT INTO posts VALUES(1,"Current content");CREATE TABLE media(filename TEXT,sha256 TEXT);')
   db.execute('INSERT INTO media VALUES(?,?)',('cover.webp',hashlib.sha256(image).hexdigest()))
  return data
 def test_read_only_export_round_trips_and_preserves_production_fixture(self):
  with tempfile.TemporaryDirectory() as path:
   root=Path(path);source=self.fixture(root);before=sync.digest(source/'arena.sqlite')
   code=sync.REMOTE_EXPORT.replace("APP=Path('/opt/arenaturka-astro')",'APP=Path('+repr(str(root))+')').replace("RAM=Path('/dev/shm')",'RAM=Path('+repr(str(root))+')')
   archive=subprocess.check_output([sys.executable,'-c',code]);destination=root/'received';destination.mkdir()
   manifest=sync.receive_snapshot(io.BytesIO(archive),destination)
   self.assertEqual(sync.digest(source/'arena.sqlite'),before)
   self.assertEqual(manifest['counts']['posts'],1)
   self.assertEqual((destination/'media/cover.webp').read_bytes(),b'local-image')
   self.assertFalse(list(root.glob('arena-local-export-*')))
 def test_corrupt_media_is_rejected(self):
  with tempfile.TemporaryDirectory() as path:
   root=Path(path);source=self.fixture(root)
   code=sync.REMOTE_EXPORT.replace("APP=Path('/opt/arenaturka-astro')",'APP=Path('+repr(str(root))+')').replace("RAM=Path('/dev/shm')",'RAM=Path('+repr(str(root))+')')
   original=subprocess.check_output([sys.executable,'-c',code]);changed=io.BytesIO()
   with tarfile.open(fileobj=io.BytesIO(original),mode='r:gz') as old,tarfile.open(fileobj=changed,mode='w:gz') as new:
    for entry in old:
     body=old.extractfile(entry).read()
     if entry.name=='media/cover.webp':body=b'wrong-image'
     entry.size=len(body);new.addfile(entry,io.BytesIO(body))
   destination=root/'received';destination.mkdir()
   with self.assertRaisesRegex(RuntimeError,'checksum'):sync.receive_snapshot(io.BytesIO(changed.getvalue()),destination)
 def test_archive_cannot_escape_destination(self):
  manifest={'format':'arena-local-preview-v1','database_sha256':'x','counts':{},'media':{}}
  body=io.BytesIO()
  with tarfile.open(fileobj=body,mode='w:gz') as archive:
   for name,data in [('manifest.json',json.dumps(manifest).encode()),('../outside',b'bad')]:
    entry=tarfile.TarInfo(name);entry.size=len(data);archive.addfile(entry,io.BytesIO(data))
  with tempfile.TemporaryDirectory() as path:
   with self.assertRaisesRegex(RuntimeError,'Unsafe'):sync.receive_snapshot(io.BytesIO(body.getvalue()),Path(path))
 def test_local_environment_shadows_credentials_and_is_loopback_staging(self):
  with tempfile.TemporaryDirectory() as path:
   root=Path(path);data=root/'preview';data.mkdir();(root/'.env').write_text('SMTP_PASSWORD=production\nANOTHER_SECRET=private\nPUBLIC_SITE_URL=https://arenaturka.com\n')
   with patch.dict(os.environ,{'SMTP_PASSWORD':'inherited','GOOGLE_OAUTH_CLIENT_SECRET':'inherited'}):env=sync.local_environment(data,root)
   self.assertEqual(env['SMTP_PASSWORD'],'');self.assertEqual(env['ANOTHER_SECRET'],'');self.assertEqual(env['GOOGLE_OAUTH_CLIENT_SECRET'],'')
   self.assertEqual(env['PUBLIC_SITE_URL'],'http://127.0.0.1:4345');self.assertEqual(env['SITE_ENV'],'staging');self.assertEqual(env['MEMBER_MAIL_AVAILABLE'],'0')
   self.assertEqual(env['MEMBER_MAIL_QUEUE_KEY'],sync.local_environment(data,root)['MEMBER_MAIL_QUEUE_KEY'])
 def test_sanitization_preserves_content_and_only_local_preview_sessions(self):
  with tempfile.TemporaryDirectory() as path:
   root=Path(path);data=self.fixture(root);previous=root/'old';previous.mkdir()
   for location in [data,previous]:
    with closing(sqlite3.connect(location/'arena.sqlite')) as db, db:
     db.executescript('CREATE TABLE admins(id INTEGER PRIMARY KEY,username TEXT UNIQUE,password_hash TEXT);CREATE TABLE sessions(token_hash TEXT,admin_id INTEGER,csrf TEXT,expires_at INTEGER);CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT);')
     db.execute('INSERT INTO admins VALUES(1,?,?)',(sync.PREVIEW_ADMIN if location==previous else 'Production admin','secret-hash'))
     db.execute('INSERT INTO sessions VALUES(?,?,?,?)',('local-hash' if location==previous else 'production-hash',1,'csrf',4102444800))
   with closing(sqlite3.connect(data/'arena.sqlite')) as db, db:
    db.executescript("PRAGMA foreign_keys=ON;CREATE TABLE background_jobs(id INTEGER PRIMARY KEY);CREATE TABLE content_transfers(id INTEGER PRIMARY KEY,job_id INTEGER REFERENCES background_jobs(id));CREATE TABLE content_transfer_items(transfer_id INTEGER REFERENCES content_transfers(id));CREATE TABLE content_transfer_chunks(transfer_id INTEGER REFERENCES content_transfers(id));INSERT INTO background_jobs VALUES(1);INSERT INTO content_transfers VALUES(1,1);INSERT INTO content_transfer_items VALUES(1);INSERT INTO content_transfer_chunks VALUES(1);")
   sync.prepare_local_copy(data,previous)
   with closing(sqlite3.connect(data/'arena.sqlite')) as db, db:
    self.assertEqual(db.execute('SELECT title FROM posts').fetchone()[0],'Current content')
    self.assertEqual(db.execute('SELECT token_hash FROM sessions').fetchall(),[('local-hash',)])
    self.assertEqual(db.execute('SELECT value FROM settings WHERE key="partnership_sales_enabled"').fetchone()[0],'0')
    self.assertEqual(db.execute('SELECT DISTINCT password_hash FROM admins').fetchall(),[('disabled',)])
    self.assertEqual(db.execute('SELECT COUNT(*) FROM background_jobs').fetchone()[0],0)
    self.assertEqual(db.execute('SELECT COUNT(*) FROM content_transfers').fetchone()[0],0)
 def preview_database(self,directory,title,preview=False):
  directory.mkdir(parents=True,exist_ok=True)
  with closing(sqlite3.connect(directory/'arena.sqlite')) as db, db:
   db.executescript('CREATE TABLE posts(id INTEGER PRIMARY KEY,title TEXT);CREATE TABLE media(filename TEXT,sha256 TEXT);CREATE TABLE admins(id INTEGER PRIMARY KEY,username TEXT UNIQUE,password_hash TEXT);CREATE TABLE sessions(token_hash TEXT,admin_id INTEGER,csrf TEXT,expires_at INTEGER);CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT);')
   db.execute('INSERT INTO posts VALUES(1,?)',(title,))
   db.execute('INSERT INTO admins VALUES(1,?,?)',(sync.PREVIEW_ADMIN if preview else 'Production admin','hash'))
   db.execute('INSERT INTO sessions VALUES(?,?,?,?)',('local-session' if preview else 'production-session',1,'csrf',4102444800))
 def exercise_refresh(self,fail_export=False,fail_start=False):
  with tempfile.TemporaryDirectory() as path:
   root=Path(path);target=root/'data/local-preview';previous=root/'data/local-preview.previous';control=root/'data/local-preview-control.json'
   self.preview_database(target,'Unsynced local draft',True);self.preview_database(previous,'Older local draft',True)
   before=sync.digest(target/'arena.sqlite')
   def download(stage):
    if fail_export:raise RuntimeError('broken transfer')
    self.preview_database(stage,'Current live content')
    return {'created_at':'2026-10-26T00:00:00Z','counts':sync.verify_database(stage/'arena.sqlite'),'media':{}}
   with patch.multiple(sync,ROOT=root,TARGET=target,PREVIOUS=previous,CONTROL=control),patch.object(sync,'download',side_effect=download),patch.object(sync,'check_schema'),patch.object(sync,'dev') as dev,patch.object(sync.socket,'create_connection',side_effect=ConnectionRefusedError),patch.object(sync,'start',side_effect=[RuntimeError('launch failed'),None] if fail_start else None):
    if fail_export or fail_start:
     with self.assertRaisesRegex(RuntimeError,'broken transfer' if fail_export else 'launch failed'):sync.refresh()
    else:sync.refresh()
   def title(directory):
    with closing(sqlite3.connect(directory/'arena.sqlite')) as db, db:return db.execute('SELECT title FROM posts').fetchone()[0]
   if fail_export:
    self.assertEqual(sync.digest(target/'arena.sqlite'),before);dev.assert_not_called()
   if fail_export or fail_start:
    self.assertEqual(title(target),'Unsynced local draft');self.assertEqual(title(previous),'Older local draft');self.assertFalse(control.exists())
   else:
    self.assertEqual(title(target),'Current live content');self.assertEqual(title(previous),'Unsynced local draft');self.assertTrue(json.loads(control.read_text())['workers_started'])
   self.assertFalse(list((root/'data').glob('.local-preview-import-*')))
   self.assertFalse(list((root/'data').glob('.local-preview-preserved-*')))
 def test_failed_export_never_stops_or_replaces_current_preview(self):self.exercise_refresh(fail_export=True)
 def test_failed_start_restores_local_data_and_retains_previous_recovery(self):self.exercise_refresh(fail_start=True)
 def test_successful_refresh_retains_unsynced_drafts_as_previous_copy(self):self.exercise_refresh()
 def test_worker_stop_rejects_changed_process_identity(self):
  with tempfile.TemporaryDirectory() as temporary:
   root=Path(temporary);path=root/'data/local-preview-resources.json';path.parent.mkdir();path.write_text(json.dumps({'processes':[{'type':'content-worker','owned':True,'pid':123456,'startedAt':'original'}]}))
   with patch.object(sync,'ROOT',root),patch.object(sync.subprocess,'run',return_value=subprocess.CompletedProcess([],0,'node unrelated.js','')),patch.object(sync.os,'kill') as kill:
    with self.assertRaisesRegex(RuntimeError,'identity changed'):sync.stop_content_worker()
    kill.assert_not_called()
 def test_worker_stop_signals_only_registered_owned_process(self):
  with tempfile.TemporaryDirectory() as temporary:
   root=Path(temporary);path=root/'data/local-preview-resources.json';path.parent.mkdir();path.write_text(json.dumps({'processes':[{'type':'content-worker','owned':True,'pid':123456}]}))
   with patch.object(sync,'ROOT',root),patch.object(sync.subprocess,'run',return_value=subprocess.CompletedProcess([],0,'node scripts/background-worker.mjs','')),patch.object(sync.os,'waitpid',side_effect=ChildProcessError),patch.object(sync.os,'kill',side_effect=[None,ProcessLookupError]) as kill:
    sync.stop_content_worker();self.assertEqual(kill.call_args_list[0].args,(123456,sync.signal.SIGTERM));self.assertEqual(json.loads(path.read_text())['processes'],[])
if __name__=='__main__':unittest.main()
