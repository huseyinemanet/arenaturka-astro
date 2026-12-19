#!/usr/bin/env python3
"""Refresh running-image security evidence without updating or publishing software."""
import fcntl
import json
import os
import blue_green
from pathlib import Path
import tempfile
from release import ROOT,audit_details,atomic_write,inspect,scan_npm_packages,scan_os_packages

def main():
    with open('/tmp/arenaturka-deployment.lock','a') as lock:
        try:
            fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:
            print('Deployment lock busy, leaving release evidence intact')
            return
        container=f'arenaturka-astro-{blue_green.active_slot()}-1'
        image=inspect('container',container)['Image']
        npm=scan_npm_packages(image,block=False)
        with tempfile.TemporaryDirectory(prefix='arena-security-audit-') as temporary:
            report=Path(temporary)/'os.json'
            os_summary=scan_os_packages(image,report,block=False)
            npm.update(audit_details(image,report))
            if inspect('container',container)['Image']!=image:raise RuntimeError('Running image changed during audit')
            atomic_write(ROOT/'deploy/os-security-scan.json',report.read_text())
            path=ROOT/'data/security-audit.json'
            atomic_write(path,json.dumps(npm|{'os':os_summary})+'\n');os.chown(path,1000,1000)
        print(json.dumps({'status':'verified','image':image,'npm':npm['counts'],'os':os_summary}))

if __name__=='__main__':
    try:main()
    except BaseException:
        # Fail closed in Site Health without persisting scanner error text.
        path=ROOT/'data/security-audit.json'
        try:
            prior=json.loads(path.read_text()) if path.exists() else {}
            atomic_write(path,json.dumps(prior|{'failed':True})+'\n');os.chown(path,1000,1000)
        except Exception:pass
        raise
