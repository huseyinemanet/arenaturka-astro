#!/usr/bin/env python3
"""Explicit offline storage maintenance; never called by HTTP/startup/migrations.

Default: rehearse on RAM-only SQLite backup. --apply stops the existing runtime,
checks every stored value/schema on a converted copy, then uses SQLite backup
for a transactional in-place replacement (preserving inode/permissions).
"""
import argparse
from contextlib import closing, contextmanager
import blue_green
import fcntl
import hashlib
import json
from pathlib import Path
import shutil
import sqlite3
import subprocess
import tempfile


def fingerprint(db):
    schema=db.execute("SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY type,name").fetchall()
    tables={}
    for (name,) in db.execute("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name"):
        quoted='"'+name.replace('"','""')+'"'
        # Hash typed values, including blobs; sorting keeps implicit rowid changes
        # from masquerading as logical data changes. No values leave RAM.
        rows=[]
        for row in db.execute('SELECT * FROM '+quoted):
            encoded=json.dumps([{'blob':v.hex()} if isinstance(v,bytes) else v for v in row],ensure_ascii=True,separators=(',',':')).encode()
            rows.append(hashlib.sha256(encoded).digest())
        tables[name]=(len(rows),hashlib.sha256(b''.join(sorted(rows))).hexdigest())
    return {'schema':schema,'tables':tables,'user_version':db.execute('PRAGMA user_version').fetchone()[0],'application_id':db.execute('PRAGMA application_id').fetchone()[0]}


def validate(db):
    if db.execute('PRAGMA integrity_check').fetchall()!=[('ok',)] or db.execute('PRAGMA foreign_key_check').fetchall():
        raise RuntimeError('Database validation failed')


def convert(source, target):
    source.backup(target)
    validate(target)
    before=fingerprint(target)
    initial=target.execute('PRAGMA page_count').fetchone()[0]*target.execute('PRAGMA page_size').fetchone()[0]
    target.execute('PRAGMA auto_vacuum=INCREMENTAL')
    target.execute('VACUUM')
    validate(target)
    if target.execute('PRAGMA auto_vacuum').fetchone()[0]!=2 or fingerprint(target)!=before:
        raise RuntimeError('Conversion changed logical data/schema')
    return {'beforeBytes':initial,'afterBytes':target.execute('PRAGMA page_count').fetchone()[0]*target.execute('PRAGMA page_size').fetchone()[0],'tablesVerified':len(before['tables']),'allValuesAndSchemaPreserved':True}


def command(*args):
    return subprocess.check_output(args,text=True).strip()


@contextmanager
def staging():
    path=tempfile.mkdtemp(prefix='arena-incremental-',dir='/dev/shm')
    try:
        yield path
    except Exception:
        # Keep verified originals if restore itself fails; never erase the only
        # current recovery material while diagnosing an unsuccessful conversion.
        print('Maintenance failed; RAM recovery retained at '+path,flush=True)
        raise
    else:
        shutil.rmtree(path)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply',action='store_true')
    args=parser.parse_args()
    path=Path('/opt/arenaturka-astro/data/arena.sqlite')
    container=f'arenaturka-astro-{blue_green.active_slot()}-1'
    with open('/tmp/arenaturka-deployment.lock','a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        if shutil.disk_usage('/dev/shm').free<path.stat().st_size*4+64*1024*1024:
            raise RuntimeError('Insufficient RAM staging space')
        stopped=False
        try:
            if args.apply:
                if command('docker','inspect','--format','{{.State.Running}}',container)!='true':
                    raise RuntimeError('Expected healthy running container before maintenance')
                command('docker','exec',container,'node','scripts/healthcheck.mjs')
                command('docker','stop','-t','30',container);stopped=True
            with staging() as tmp:
                with closing(sqlite3.connect('file:'+str(path)+'?mode=ro',uri=True)) as source, closing(sqlite3.connect(str(Path(tmp)/'converted.sqlite'))) as target:
                    report=convert(source,target)
                    if args.apply:
                        # Source stays available as a verified RAM rollback copy.
                        with closing(sqlite3.connect(str(Path(tmp)/'original.sqlite'))) as original:
                            source.backup(original);validate(original)
                            if fingerprint(source)!=fingerprint(original):raise RuntimeError('Original backup mismatch')
                            with closing(sqlite3.connect(path)) as live:
                                try:
                                    target.backup(live);validate(live)
                                    if fingerprint(live)!=fingerprint(target):raise RuntimeError('Installed data mismatch')
                                    if live.execute('PRAGMA auto_vacuum').fetchone()[0]!=2:raise RuntimeError('Mode not applied')
                                except Exception:
                                    original.backup(live);validate(live)
                                    raise
                report['applied']=args.apply
                print(json.dumps(report),flush=True)
        finally:
            if stopped:command('docker','start',container)


if __name__=='__main__':main()
