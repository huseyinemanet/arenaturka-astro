#!/usr/bin/env python3
"""Pull verified Astro snapshots over existing SSH; runs on the user's Mac."""
import fcntl,hashlib,json,os,re,sqlite3,subprocess,tarfile,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
DEST=ROOT/'private/backups/astro-offsite'
SSH=['/usr/bin/ssh','-o','BatchMode=yes','-o','ConnectTimeout=15','arenaturka']

def digest_stream(stream):return hashlib.file_digest(stream,'sha256').hexdigest()

def verify(archive_path):
    # Stream gzip once. Random extraction per image would repeatedly decompress
    # the archive and make a real media library needlessly slow to verify.
    with tempfile.TemporaryDirectory(prefix='astro-restore-') as temp:
        report=None;seen=set();dbpath=Path(temp)/'arena.sqlite'
        with tarfile.open(archive_path,'r|gz') as archive:
            for entry in archive:
                name=entry.name
                if entry.issym() or entry.islnk() or name.startswith('/') or '..' in Path(name).parts:raise RuntimeError('Unexpected archive entry')
                if entry.isdir():continue
                if not entry.isfile() or name in seen:raise RuntimeError('Unexpected or duplicate backup entry')
                seen.add(name);stream=archive.extractfile(entry)
                if name=='manifest.json':
                    if report:raise RuntimeError('Duplicate manifest')
                    report=json.load(stream)
                    if report.get('format')!='arenaturka-backup-v1':raise RuntimeError('Unknown backup format')
                    continue
                if not report:raise RuntimeError('Manifest must be first')
                if name=='arena.sqlite':
                    with dbpath.open('wb') as output:
                        import shutil
                        shutil.copyfileobj(stream,output)
                    with dbpath.open('rb') as restored:actual=digest_stream(restored)
                    expected=report['database_sha256']
                elif name=='source.tar.gz':actual=digest_stream(stream);expected=report['source_sha256']
                elif name.startswith('media/') and name[6:] in report['media']:
                    actual=digest_stream(stream);expected=report['media'][name[6:]]['sha256']
                else:raise RuntimeError('Unknown backup entry')
                if actual!=expected:raise RuntimeError('Backup hash mismatch: '+name)
        if not report or seen!={'manifest.json','arena.sqlite','source.tar.gz',*('media/'+name for name in report['media'])}:raise RuntimeError('Incomplete backup')
        db=sqlite3.connect(dbpath)
        if db.execute('PRAGMA integrity_check').fetchone()[0]!='ok' or db.execute('PRAGMA foreign_key_check').fetchall():raise RuntimeError('Restore check failed')
        restored={table:db.execute('SELECT count(*) FROM '+table).fetchone()[0] for table in report['counts']};db.close()
        if restored!=report['counts']:raise RuntimeError('Restored row counts differ')
        return {'ok':True,'snapshot':report['snapshot'],'counts':report['counts'],'media_files':len(report['media']),'restore_sqlite':'passed','all_media_sha256':'passed'}

def main():
    os.umask(0o077);DEST.mkdir(parents=True,exist_ok=True,mode=0o700)
    with (DEST/'.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        from datetime import datetime
        from zoneinfo import ZoneInfo
        stamp=datetime.now(ZoneInfo('Europe/Istanbul')).strftime('%Y%m%dT%H%M%S%fZ')
        if '--force' not in __import__('sys').argv and (DEST/'last-verification.json').exists():
            last=json.loads((DEST/'last-verification.json').read_text())
            created=datetime.strptime(last['snapshot'],'%Y%m%dT%H%M%S%fZ').replace(tzinfo=ZoneInfo('UTC')).astimezone(ZoneInfo('Europe/Istanbul'))
            if created.date()==datetime.now(ZoneInfo('Europe/Istanbul')).date():
                print(json.dumps({'ok':True,'unchanged':True,'reason':'Already backed up today on Mac'}));return
        pending=DEST/(stamp+'.pending')
        try:
            with pending.open('wb') as output:subprocess.run(SSH+['sudo -n /usr/local/sbin/arenaturka-astro-export'],stdout=output,check=True,timeout=900)
            report=verify(pending);target=DEST/(report['snapshot']+'.tar.gz');os.replace(pending,target)
            for old in sorted(DEST.glob('????????T????????????Z.tar.gz'))[:-14]:old.unlink()
            report['server_retained']=0;report['local_retained']=len(list(DEST.glob('????????T????????????Z.tar.gz')))
            (DEST/'last-verification.json').write_text(json.dumps(report,indent=2))
            acknowledge="import sys,json,os,pathlib; p=pathlib.Path('/opt/arenaturka-astro/data/offsite-backup-status.json'); temp=p.with_suffix('.pending'); temp.write_text(sys.stdin.read()); os.chmod(temp,0o600); os.chown(temp,1000,1000); os.replace(temp,p)"
            import shlex
            subprocess.run(SSH+['sudo -n python3 -c '+shlex.quote(acknowledge)],input=json.dumps(report).encode(),check=True)
            print(json.dumps(report))
        finally:
            if pending.exists():pending.unlink()

if __name__=='__main__':main()
