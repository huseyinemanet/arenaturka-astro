#!/usr/bin/env python3
"""Refresh a loopback-only preview from a read-only production snapshot. Never deploys."""
import argparse,fcntl,hashlib,json,os,re,secrets,shutil,socket,sqlite3,subprocess,sys,tarfile,tempfile,time,urllib.request
from pathlib import Path
from contextlib import closing

ROOT=Path(__file__).resolve().parents[1]
TARGET=ROOT/'data/local-preview'
PREVIOUS=ROOT/'data/local-preview.previous'
CONTROL=ROOT/'data/local-preview-control.json'
CONTENT_TABLES=('posts','pages','members','categories','tags','media','media_albums','media_album_items','post_tags','comments','guest_comments','polls','poll_options','poll_votes','partnership_requests','partnership_quotes','partnership_publications','partnership_events')
CLEAR_TABLES=('admin_elevations','sessions','member_sessions','member_auth_tokens','member_account_actions','member_google_pending','admin_oauth_flows','oauth_states','google_accounts','member_credentials','member_mail_events','member_mail_outbox','contact_mail_outbox','media_metadata_versions','media_job_changes','background_jobs','background_worker_state','member_mail_worker_state','login_attempts','member_auth_limits','contact_form_limits','comment_limits','poll_limits','partnership_limits')
PREVIEW_ADMIN='Tasarım önizlemesi'

# Executed over SSH, not installed on the server. All production DB access is read-only.
REMOTE_EXPORT=r'''
import hashlib,io,json,os,shutil,sqlite3,sys,tarfile,tempfile,time
from pathlib import Path
from contextlib import closing
from datetime import datetime,timezone
APP=Path('/opt/arenaturka-astro')
RAM=Path('/dev/shm')
os.umask(0o077)
def sha(path):
 with path.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
source_path=APP/'data/arena.sqlite'
if shutil.disk_usage(RAM).free<source_path.stat().st_size+16*1024**2:raise RuntimeError('Insufficient snapshot RAM')
with tempfile.TemporaryDirectory(prefix='arena-local-export-',dir=RAM) as temporary:
 snapshot=Path(temporary)/'arena.sqlite'
 source=sqlite3.connect(source_path.as_uri()+'?mode=ro',uri=True,timeout=10)
 destination=sqlite3.connect(snapshot)
 started=time.monotonic()
 def progress(*args):
  if time.monotonic()-started>60:raise TimeoutError('Snapshot deadline exceeded')
 try:source.backup(destination,pages=256,progress=progress,sleep=.05)
 finally:source.close();destination.close()
 with closing(sqlite3.connect(snapshot)) as db, db:
  tables={r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
  names=__TABLES__
  counts={name:db.execute('SELECT count(*) FROM '+name).fetchone()[0] for name in names if name in tables}
  references=dict(db.execute('SELECT filename,sha256 FROM media')) if 'media' in tables else {}
 media={}
 directory=APP/'data/media'
 if directory.exists():
  for path in sorted(directory.iterdir()):
   if not path.is_file() or path.is_symlink():raise RuntimeError('Unexpected media entry')
   media[path.name]={'sha256':sha(path),'size':path.stat().st_size}
 for name,digest in references.items():
  if media.get(name,{}).get('sha256')!=digest:raise RuntimeError('Snapshot media changed; retry later')
 manifest={'format':'arena-local-preview-v1','created_at':datetime.now(timezone.utc).isoformat(),'database_sha256':sha(snapshot),'counts':counts,'media':media}
 with tarfile.open(fileobj=sys.stdout.buffer,mode='w|gz',compresslevel=1) as archive:
  data=json.dumps(manifest).encode();info=tarfile.TarInfo('manifest.json');info.size=len(data);info.mode=0o600;archive.addfile(info,io.BytesIO(data))
  archive.add(snapshot,arcname='arena.sqlite',recursive=False)
  for name in media:archive.add(directory/name,arcname='media/'+name,recursive=False)
'''.replace('__TABLES__',repr(CONTENT_TABLES))

def digest(path):
 with Path(path).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()

def counts(db):
 tables={row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
 return {name:db.execute('SELECT count(*) FROM '+name).fetchone()[0] for name in CONTENT_TABLES if name in tables}

def verify_database(path,expected=None):
 with closing(sqlite3.connect(Path(path).as_uri()+'?mode=ro',uri=True)) as db, db:
  if db.execute('PRAGMA integrity_check').fetchone()[0]!='ok' or db.execute('PRAGMA foreign_key_check').fetchall():raise RuntimeError('Database integrity check failed')
  actual=counts(db)
  if expected is not None and actual!=expected:raise RuntimeError('Content counts differ from the snapshot')
 return actual

def receive_snapshot(stream,directory):
 directory=Path(directory);seen=set();manifest=None
 with tarfile.open(fileobj=stream,mode='r|gz') as archive:
  for entry in archive:
   name=entry.name
   if not entry.isfile() or entry.issym() or entry.islnk() or name in seen or name.startswith('/') or '..' in Path(name).parts:raise RuntimeError('Unsafe snapshot entry')
   seen.add(name)
   if name=='manifest.json':
    if manifest is not None or len(seen)!=1 or entry.size>16*1024**2:raise RuntimeError('Invalid snapshot manifest')
    manifest=json.load(archive.extractfile(entry))
    if manifest.get('format')!='arena-local-preview-v1':raise RuntimeError('Unknown snapshot format')
    continue
   if manifest is None:raise RuntimeError('Manifest must be first')
   if name=='arena.sqlite':expected=manifest['database_sha256']
   elif name.startswith('media/') and name[6:] in manifest['media'] and Path(name[6:]).name==name[6:]:
    metadata=manifest['media'][name[6:]];expected=metadata['sha256']
    if entry.size!=metadata['size']:raise RuntimeError('Media size mismatch')
   else:raise RuntimeError('Unexpected snapshot file')
   output=directory/name;output.parent.mkdir(parents=True,exist_ok=True)
   with output.open('xb') as target:shutil.copyfileobj(archive.extractfile(entry),target)
   output.chmod(0o600)
   if digest(output)!=expected:raise RuntimeError('Snapshot checksum mismatch')
 if not manifest or seen!={'manifest.json','arena.sqlite',*('media/'+name for name in manifest['media'])}:raise RuntimeError('Incomplete snapshot')
 verify_database(directory/'arena.sqlite',manifest['counts'])
 return manifest

def download(directory):
 with tempfile.TemporaryFile() as errors:
  process=subprocess.Popen(['ssh','-o','BatchMode=yes','-o','ConnectTimeout=15','-o','ServerAliveInterval=15','-o','ServerAliveCountMax=3','arenaturka','sudo -n python3 -'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=errors)
  try:
   process.stdin.write(REMOTE_EXPORT.encode());process.stdin.close()
   manifest=receive_snapshot(process.stdout,directory)
   if process.wait(timeout=30):raise RuntimeError('Read-only snapshot export failed')
   return manifest
  finally:
   if process.poll() is None:process.terminate();process.wait(timeout=10)
   process.stdout.close()

def local_environment(directory,root=ROOT):
 directory=Path(directory)
 key_file=directory/'.local-preview-key'
 if not key_file.exists():key_file.write_text(secrets.token_hex(32));key_file.chmod(0o600)
 key=key_file.read_text().strip()
 if not re.fullmatch('[a-f0-9]{64}',key):raise RuntimeError('Invalid local preview key')
 env={key:value for key,value in os.environ.items() if key in {'PATH','HOME','USER','LOGNAME','SHELL','TMPDIR','LANG','LC_ALL','TERM'}}
 # Astro also loads .env files. Shadow every key from those files, without copying values.
 for path in Path(root).glob('.env*'):
  if not path.is_file():continue
  for line in path.read_text().splitlines():
   match=re.match(r'\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=',line)
   if match:env.setdefault(match[1],'')
 for key in ['SMTP_HOST','SMTP_PORT','SMTP_USER','SMTP_PASSWORD','SMTP_FROM','GOOGLE_OAUTH_CLIENT_ID','GOOGLE_OAUTH_CLIENT_SECRET','CLOUDINARY_API_KEY','CLOUDINARY_API_SECRET','CLOUDINARY_CLOUD_NAME','OPENAI_API_KEY']:
  env[key]=''
 env.update(NODE_ENV='development',DATA_DIR=str(directory),SITE_ENV='staging',PUBLIC_SITE_URL='http://127.0.0.1:4345',SERVER_BACKUPS='off',MEMBER_MAIL_AVAILABLE='0',MEMBER_MAIL_QUEUE_KEY=key_file.read_text().strip(),ARENA_SCHEMA_PREPARED='1',ASTRO_TELEMETRY_DISABLED='1')
 return env

def prepare_local_copy(directory,previous=None):
 directory=Path(directory);sessions=[]
 if previous and (Path(previous)/'arena.sqlite').is_file():
  with closing(sqlite3.connect((Path(previous)/'arena.sqlite').as_uri()+'?mode=ro',uri=True)) as db, db:
   sessions=db.execute('SELECT s.token_hash,s.csrf,s.expires_at FROM sessions s JOIN admins a ON a.id=s.admin_id WHERE a.username=? AND s.expires_at>?',(PREVIEW_ADMIN,int(time.time()))).fetchall()
 with closing(sqlite3.connect(directory/'arena.sqlite')) as db, db:
  db.execute('PRAGMA foreign_keys=ON')
  tables={row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
  for table in CLEAR_TABLES:
   if table in tables:db.execute('DELETE FROM '+table)
  # Production passwords and OAuth links are not used for local preview authentication.
  db.execute("UPDATE admins SET password_hash='disabled'")
  db.execute('INSERT INTO admins(username,password_hash) VALUES(?,?)',(PREVIEW_ADMIN,'disabled'))
  admin=db.execute('SELECT id FROM admins WHERE username=?',(PREVIEW_ADMIN,)).fetchone()[0]
  db.executemany('INSERT INTO sessions(token_hash,admin_id,csrf,expires_at) VALUES(?,?,?,?)',[(token,admin,csrf,min(expires,int(time.time())+43200)) for token,csrf,expires in sessions])
  db.execute("INSERT INTO settings(key,value) VALUES('partnership_sales_enabled','0') ON CONFLICT(key) DO UPDATE SET value='0'")
 local_environment(directory)

def check_schema(directory):
 result=subprocess.run(['node','scripts/migrate.mjs','--check'],cwd=ROOT,env=local_environment(directory),text=True,capture_output=True)
 if result.returncode:raise RuntimeError('Snapshot schema is not compatible with this checkout')

def dev(command,directory):
 return subprocess.run(['npx','--no-install','astro','dev',*command],cwd=ROOT,env=local_environment(directory),text=True,capture_output=True,check=True)

def start(directory):
 dev(['--background','--host','127.0.0.1','--port','4345'],directory)
 deadline=time.monotonic()+40
 while time.monotonic()<deadline:
  try:
   with urllib.request.urlopen('http://127.0.0.1:4345/admin/giris',timeout=3) as response:
    if response.status==200:return
  except (OSError,TimeoutError):pass
  time.sleep(.3)
 raise RuntimeError('Local preview failed to become ready')

def refresh(previous_data_dir=None):
 ROOT.joinpath('data').mkdir(exist_ok=True)
 current=TARGET if TARGET.exists() else Path(previous_data_dir).resolve() if previous_data_dir else None
 if current and (not (current/'arena.sqlite').is_file() or current in {ROOT,ROOT/'data'}):raise RuntimeError('Invalid current preview directory')
 if current and current!=TARGET and not str(current).startswith('/private/tmp/arena-partnership-design.') and not str(current).startswith('/tmp/arena-partnership-design.'):raise RuntimeError('External preview directory was not recognized')
 with tempfile.TemporaryDirectory(prefix='.local-preview-import-',dir=ROOT/'data') as temporary:
  stage=Path(temporary);print('Reading production snapshot and media without writing to production…',flush=True)
  manifest=download(stage);check_schema(stage)
  print('Snapshot verified. Preserving local work and restarting only the local dev server…',flush=True)
  dev(['stop'],stage)
  try:
   with socket.create_connection(('127.0.0.1',4345),timeout=.5):raise RuntimeError('Local port is still in use; nothing was replaced')
  except (ConnectionRefusedError,TimeoutError):pass
  preserved=Path(tempfile.mkdtemp(prefix='.local-preview-preserved-',dir=ROOT/'data'));preserved.rmdir()
  activated=False;old_moved=False
  try:
   if current:
    if current==TARGET:os.replace(current,preserved);old_moved=True
    else:shutil.copytree(current,preserved)
    verify_database(preserved/'arena.sqlite')
   prepare_local_copy(stage,preserved if current else None)
   verify_database(stage/'arena.sqlite',manifest['counts']);check_schema(stage)
   os.replace(stage,TARGET);activated=True
   start(TARGET)
   verify_database(TARGET/'arena.sqlite',manifest['counts'])
  except BaseException:
   if activated:
    try:dev(['stop'],TARGET)
    except Exception:pass
    shutil.rmtree(TARGET,ignore_errors=True)
   if old_moved and preserved.exists():os.replace(preserved,TARGET)
   if current and current.exists():start(current)
   if preserved.exists():shutil.rmtree(preserved)
   raise
  # Commit point: the new local server and database have been verified. Keep the
  # old recovery copy until the replacement is in place, then remove only that old copy.
  if current:
   retired=None
   if PREVIOUS.exists():
    retired=Path(tempfile.mkdtemp(prefix='.local-preview-retired-',dir=ROOT/'data'));retired.rmdir();os.replace(PREVIOUS,retired)
   try:os.replace(preserved,PREVIOUS)
   except BaseException:
    if retired:os.replace(retired,PREVIOUS)
    raise
   if retired:shutil.rmtree(retired)
  state={'data_dir':str(TARGET),'previous_data_dir':str(PREVIOUS) if current else None,'source_at':manifest['created_at'],'counts':manifest['counts'],'media_files':len(manifest['media']),'origin':'http://127.0.0.1:4345','production_access':'read-only snapshot','workers_started':False,'mail_delivery_enabled':False}
  pending=CONTROL.with_suffix('.pending');pending.write_text(json.dumps(state,ensure_ascii=False,indent=2)+'\n');pending.chmod(0o600);os.replace(pending,CONTROL)
  print(json.dumps({'ok':True,**state},ensure_ascii=False),flush=True)

def main():
 parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--previous-data-dir',type=Path);parser.add_argument('--start',action='store_true');args=parser.parse_args()
 os.umask(0o077);ROOT.joinpath('data').mkdir(exist_ok=True)
 with (ROOT/'data/.local-preview-sync.lock').open('a') as lock:
  fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
  if args.start:
   if not (TARGET/'arena.sqlite').is_file():raise RuntimeError('Run dev:sync before dev:local')
   check_schema(TARGET);start(TARGET)
  else:refresh(args.previous_data_dir)
if __name__=='__main__':main()
