#!/usr/bin/env python3
"""Local sequential HTTP probe; never starts workers or accesses production.
Requires ARENA_PHASE1_WORKDIR: an arena-phase1-* temp directory containing
ISOLATED_COPY marker and data/arena.sqlite from a read-only backup. This harness
adds a temporary session to THAT COPY. Delete the complete workdir after use.
Usage: python3 scripts/benchmark-phase1.py LABEL [0|1]
Optional ARENA_BENCH_ENTRY selects a preserved baseline server entry.
"""
import os,json,time,sqlite3,subprocess,urllib.request,urllib.parse,hashlib,secrets,statistics,socket,pathlib,sys
root=pathlib.Path(__file__).resolve().parents[1]
import tempfile,re
tmp=pathlib.Path(os.environ['ARENA_PHASE1_WORKDIR']).resolve()
if pathlib.Path(tempfile.gettempdir()).resolve() not in tmp.parents or not tmp.name.startswith('arena-phase1-'):raise RuntimeError('Only an isolated arena-phase1-* temporary directory is allowed')
if not (tmp/'ISOLATED_COPY').is_file():raise RuntimeError('Missing isolated-copy marker')
if not re.fullmatch(r'[a-z0-9-]+',sys.argv[1]):raise RuntimeError('Invalid result label')
data=tmp/'data'
database=data/'arena.sqlite'
if data.is_symlink() or database.is_symlink() or database.stat().st_nlink!=1:raise RuntimeError('Fixture must be an independent regular copy')
c=sqlite3.connect(data/'arena.sqlite'); token=secrets.token_hex(32); admin=c.execute('select id from admins limit 1').fetchone()[0];c.execute('insert into sessions(token_hash,admin_id,csrf,expires_at) values(?,?,?,?)',(hashlib.sha256(token.encode()).hexdigest(),admin,'benchmark',int(time.time())+7200));c.commit()
import unicodedata,re
def slug(v):return re.sub('[^a-z0-9]+','-',unicodedata.normalize('NFKD',v.replace('I','ı').replace('İ','i').lower().replace('ı','i')).encode('ascii','ignore').decode()).strip('-')[:100]
routes={'home':'/','category':'/kategori/'+slug(c.execute("select c.name from categories c join posts p on p.category_id=c.id where p.status='published' group by c.id order by count(*) desc limit 1").fetchone()[0]),'article':'/'+c.execute("select slug from posts where status='published' order by created_at desc,id desc limit 1").fetchone()[0],'comments':'/'+c.execute("select p.slug from posts p join comments c on c.post_id=p.id where p.status='published' and c.status='approved' group by p.id order by count(*) desc limit 1").fetchone()[0],'media':'/'+c.execute("select slug from posts where status='published' order by (length(content)-length(replace(content,'<img',''))) desc limit 1").fetchone()[0]};c.close()
label=sys.argv[1]; enabled=sys.argv[2] if len(sys.argv)>2 else '1';results={};(tmp/'routes.json').write_text(json.dumps(routes))
def get(path,auth=False):
 req=urllib.request.Request('http://127.0.0.1:14597'+urllib.parse.quote(path,safe='/?=&'),headers={'Host':'arenaturka.com',**({'Cookie':'arena_admin='+token} if auth else {})});t=time.perf_counter()
 with urllib.request.urlopen(req,timeout=30) as r:body=r.read();status=r.status
 return (time.perf_counter()-t)*1000,body,status
for kind,path in routes.items():
 env={k:v for k,v in os.environ.items() if not any(s in k for s in ['SMTP','OPENAI','IGDB','GOOGLE','GA4','CLOUDINARY'])};env.update(DATA_DIR=str(data),HOST='127.0.0.1',PORT='14597',SITE_ENV='production',PUBLIC_SITE_URL='https://arenaturka.com',ARENA_PERFORMANCE=enabled,NODE_OPTIONS='--max-old-space-size=256')
 with (tmp/'server.log').open('w') as log:
  p=subprocess.Popen(['node',os.environ.get('ARENA_BENCH_ENTRY','dist/server/entry.mjs')],cwd=root,env=env,stdout=log,stderr=log)
  try:
   for _ in range(200):
    if p.poll() is not None:raise RuntimeError('server exited; inspect private server log')
    try:
     with socket.create_connection(('127.0.0.1',14597),timeout=.1):break
    except OSError:time.sleep(.1)
   cold,html,status=get(path);(tmp/(label+'-'+kind+'.html')).write_bytes(html)
   times=[]
   for _ in range(25):
    ms,_,s=get(path);times.append(ms);assert s==200
   _,body,_=get('/api/database-capacity',True);metrics=json.loads(body).get('performance',{})
   rows=metrics.get('routes',{}).get('home' if kind=='home' else 'category' if kind=='category' else 'detail-or-page',[])
   def q(v,p):return sorted(v)[min(len(v)-1,int((len(v)-1)*p))] if v else None
   results[kind]={'coldMs':cold,'warmP50Ms':q(times,.5),'warmP95Ms':q(times,.95),'errors':0,'samples':25,'telemetry':rows,'eventLoop':metrics.get('eventLoop')}
  finally:p.terminate();p.wait(timeout=10)
(tmp/(label+'.json')).write_text(json.dumps(results,indent=2));print(json.dumps({k:{a:b for a,b in v.items() if a!='telemetry'} for k,v in results.items()},indent=2))
