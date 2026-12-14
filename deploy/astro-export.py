#!/usr/bin/env python3
"""Stream an online snapshot over SSH. Temporary DB/source exist only in RAM."""
import hashlib,io,json,os,shutil,sqlite3,sys,tarfile,tempfile
from datetime import datetime,timezone
from pathlib import Path
APP=Path('/opt/arenaturka-astro')
def sha(p):
 with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def main():
 os.umask(0o077)
 if shutil.disk_usage('/dev/shm').free<128*1024**2:raise RuntimeError('Not enough RAM space for export')
 with tempfile.TemporaryDirectory(prefix='arenaturka-export-',dir='/dev/shm') as temp:
  temp=Path(temp);dbpath=temp/'arena.sqlite';source_path=temp/'source.tar.gz'
  source=sqlite3.connect((APP/'data/arena.sqlite').as_uri()+'?mode=ro',uri=True,timeout=30);dest=sqlite3.connect(dbpath);source.backup(dest,pages=256,sleep=.05);source.close()
  rows=dest.execute('SELECT filename,sha256 FROM media ORDER BY filename').fetchall()
  counts={t:dest.execute('SELECT count(*) FROM '+t).fetchone()[0] for t in ['posts','comments','guest_comments','members','categories','tags']};dest.close()
  media={}
  for p in sorted((APP/'data/media').iterdir()):
   if not p.is_file() or p.is_symlink():raise RuntimeError('Unexpected media entry')
   media[p.name]={'sha256':sha(p),'size':p.stat().st_size}
  for name,digest in rows:
   if media.get(name,{}).get('sha256')!=digest:raise RuntimeError('Media mismatch: '+name)
  with tarfile.open(source_path,'w:gz') as t:
   for name in ['dist','.dockerignore','.gitignore','components.json','AGENTS.md','Dockerfile','Dockerfile.release','Dockerfile.release.dockerignore','OPERATIONS.md','compose.yaml','astro.config.mjs','tsconfig.json','package.json','package-lock.json','src','public','scripts','deploy','docs','.google-oauth.env','.cloudinary.env','.r2.env','.cloudflare-services.env','.member-mail.env','.ga4.env','.igdb.env','.openai.env','.iyzico.env']:
    if (APP/name).exists():t.add(APP/name,arcname=name,filter=lambda info:None if Path(info.name).name.startswith('._') else info)
   for name in ['arenaturka-astro-export','arenaturka-astro-status']:
    p=Path('/usr/local/sbin')/name
    if p.exists():t.add(p,arcname='host-operations/'+name)
  manifest={'format':'arenaturka-backup-v1','snapshot':datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ'),'created_at':datetime.now(timezone.utc).isoformat(),'database_sha256':sha(dbpath),'source_sha256':sha(source_path),'counts':counts,'media':media,'server_retention':0,'transport':'SSH stream; RAM-only temporary files'}
  with tarfile.open(fileobj=sys.stdout.buffer,mode='w|gz',dereference=True) as t:
   data=json.dumps(manifest,ensure_ascii=False).encode();info=tarfile.TarInfo('manifest.json');info.size=len(data);info.mode=0o600;t.addfile(info,io.BytesIO(data))
   t.add(dbpath,arcname='arena.sqlite');t.add(source_path,arcname='source.tar.gz')
   for name in media:t.add(APP/'data/media'/name,arcname='media/'+name)
if __name__=='__main__':main()
