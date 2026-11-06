// Local Docker only. SOURCE must be a consistent offline SQLite snapshot.
import {execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {capacityRun} from './capacity-client.mjs';
const [source,output]=process.argv.slice(2);if(!output)throw Error('Usage: node scripts/benchmark-capacity.mjs SOURCE_SQLITE OUTPUT_JSON');
const root=resolve('.'),scratch=mkdtempSync(join(tmpdir(),'arena-capacity-')),tag='arena-capacity-'+process.pid,image='node:24.22.2-bookworm-slim';let container,volume;const results=[];
const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:16*1024*1024}).trim();
const suite=process.env.ARENA_CAPACITY_SUITE||'capacity',heap=process.env.ARENA_CAPACITY_HEAP||'256';if(!['256','auto'].includes(heap))throw Error('Invalid isolated heap profile');
if(!['capacity','workers','worker-only','budgets','ttl','diagnostic','diagnostic-on','sizes'].includes(suite))throw Error('Invalid isolated suite');
if(process.env.ARENA_CAPACITY_MEMORY&&![384,512,768].includes(Number(process.env.ARENA_CAPACITY_MEMORY)))throw Error('Invalid isolated memory limit');
const cleanup=()=>{if(container){try{docker('rm','-f',container);}catch{}container=null;}if(volume){try{docker('volume','rm',volume);}catch{}volume=null;}};
const finish=()=>{cleanup();try{docker('network','rm',tag);}catch{}rmSync(scratch,{recursive:true,force:true});};
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{finish();process.exit(130);});
writeFileSync(join(scratch,'setup.mjs'),`import {db} from '/app/src/lib/db.mjs';import {createHash} from 'node:crypto';import {writeFileSync} from 'node:fs';
db.prepare("UPDATE background_jobs SET status='succeeded',owner='',lease_until=0 WHERE status IN ('queued','running')").run();db.prepare("INSERT INTO background_jobs(kind,operation,payload,status,created_at,updated_at) VALUES('maintenance','game-cycle','{}','failed',?,?)").run(Date.now(),Date.now());
const id=Number(db.prepare('SELECT COALESCE(MAX(id),0)+1 n FROM admins').get().n);db.prepare("INSERT INTO admins VALUES(?,'capacity-fixture','unused')").run(id);db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(createHash('sha256').update('capacity-local-session').digest('hex'),id,'local-only',Math.floor(Date.now()/1000)+86400);
const routes=db.prepare("SELECT '/'||p.slug route FROM posts p WHERE p.status='published' AND NOT EXISTS(SELECT 1 FROM pages WHERE slug=p.slug) AND NOT EXISTS(SELECT 1 FROM post_slug_history WHERE slug=p.slug) ORDER BY p.created_at DESC,p.id DESC LIMIT 300").all().map(r=>r.route);writeFileSync('/data/capacity-routes.json',JSON.stringify(routes));writeFileSync('/data/capacity-phase','setup');if(process.env.ARENA_CAPACITY_SUITE==='sizes'){const sizes=new Set(routes.slice(0,250));for(const order of ["(SELECT COUNT(*) FROM comment_entries c WHERE c.post_id=p.id AND c.status='approved') DESC",'length(p.content) DESC','((p.id*1103515245+12345)%2147483647)'])for(const row of db.prepare("SELECT '/'||p.slug route FROM posts p WHERE status='published' AND NOT EXISTS(SELECT 1 FROM pages WHERE slug=p.slug) AND NOT EXISTS(SELECT 1 FROM post_slug_history WHERE slug=p.slug) ORDER BY "+order+" LIMIT 150").all())sizes.add(row.route);writeFileSync('/data/capacity-size-routes.json',JSON.stringify([...sizes]));}db.close();`);
const profiles=suite==='sizes'?[false,true].map(enabled=>({memory:384,mode:'web',enabled})):suite==='worker-only'?[384,512,768].map(memory=>({memory,mode:'workers',enabled:false})):suite.startsWith('diagnostic')?[{memory:384,mode:'web',enabled:suite==='diagnostic-on'}]:suite==='budgets'?[8,16,32].map(budget=>({memory:512,mode:'web',enabled:true,budget})):suite==='ttl'?[1,15,120,300].map(ttl=>({memory:384,mode:'web',enabled:true,ttl})):suite==='workers'?[384,512,768].flatMap(memory=>[false,true].map(enabled=>({memory,mode:'combined',enabled}))):[384,512,768].flatMap(memory=>[false,true].map(enabled=>({memory,mode:'web',enabled})));
try{
 if(suite.startsWith('diagnostic'))docker('network','create','--opt','com.docker.network.bridge.enable_ip_masquerade=false',tag);else docker('network','create','--internal',tag);
 for(const profile of profiles){
  if(process.env.ARENA_CAPACITY_MEMORY&&profile.memory!==Number(process.env.ARENA_CAPACITY_MEMORY))continue;
  cleanup();container=tag+'-web';volume=tag+'-data';docker('volume','create',volume);
  const mounts=['dist','src','scripts','package.json','node_modules'].flatMap(p=>['-v',join(root,p)+':/app/'+p+':ro']);
  docker('run','-d','--name',container,'--network',tag,'--memory',profile.memory+'m','--memory-swap',profile.memory+'m','--cpus','1','--pids-limit','128','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--tmpfs','/tmp:rw,size=16m','-p','127.0.0.1::4321','-v',volume+':/data','-v',realpathSync(source)+':/fixture.sqlite:ro','-v',scratch+':/bench:ro',...mounts,'-w','/app','-e','DATA_DIR=/data','-e','SITE_ENV=production','-e','PUBLIC_SITE_URL=https://arenaturka.com','-e','HOST=0.0.0.0','-e','PORT=4321','-e','SERVER_BACKUPS=off','-e','ARENA_CAPACITY_SUITE='+suite,'-e','ARENA_PERFORMANCE=1','-e','ARENA_CAPACITY_OBSERVER=1','-e','ARENA_HTML_CACHE='+(profile.enabled?'1':'0'),'-e','ARENA_HTML_CACHE_BYTES='+((profile.budget||8)*1048576),'-e','ARENA_HTML_CACHE_TTL_SECONDS='+(profile.ttl||120),'-e','NODE_OPTIONS='+(heap==='auto'?'':'--max-old-space-size=256 ')+'--import=/app/scripts/capacity-observer.mjs',image,'sh','-c','cp /fixture.sqlite /data/arena.sqlite && node /bench/setup.mjs && ARENA_SCHEMA_PREPARED=1 exec node '+(profile.mode==='combined'?'scripts/start-production.mjs':profile.mode==='workers'?'scripts/background-worker.mjs':'dist/server/entry.mjs'));
  let seeded=false;for(let n=0;n<150;n++){try{docker('exec',container,'test','-f','/data/capacity-routes.json');seeded=true;break;}catch{await new Promise(r=>setTimeout(r,100));}}if(!seeded)throw Error('Seed failed: '+docker('logs',container).slice(-1600));
  const run=async config=>{const options={host:container,...config,id:suite+'-'+results.length};let value;try{
   if(config.transport==='host'){
    docker('exec',container,'sh','-c','printf %s \"$1\" > /data/capacity-phase','sh',options.id);const port=Number(docker('port',container,'4321/tcp').split(':').at(-1));docker('cp',container+':/data/capacity-routes.json',join(scratch,'capacity-routes.json'));docker('cp',container+':/data/arena.sqlite',join(scratch,'arena.sqlite')); // Client host copy only for route/control; no mutation in host diagnostic.
    value=await capacityRun({...options,host:'127.0.0.1',port,data:scratch,invalidate:false});value.processes=JSON.parse(docker('exec',container,'node','-e',"const fs=require('fs');console.log(JSON.stringify(fs.readdirSync('/data').filter(x=>/^capacity-observer-[0-9]+[.]json$/.test(x)).map(x=>JSON.parse(fs.readFileSync('/data/'+x))).filter(x=>x.phase===process.argv[1])))",options.id));
   }else value=JSON.parse(docker('run','--rm','--network',tag,'--memory','256m','--cpus','1','-v',volume+':/data','-v',join(root,'scripts')+':/app/scripts:ro','-w','/app',image,'node','scripts/capacity-client.mjs',JSON.stringify(options)));
   }catch(error){const state=JSON.parse(docker('inspect',container))[0].State;results.push({profile,id:options.id,valid:false,failure:'client-or-runtime-failed',containerState:{running:state.Running,oomKilled:state.OOMKilled,exitCode:state.ExitCode}});writeFileSync(output,JSON.stringify({suite,image,webHeap:heap,incomplete:true,results},null,2)+'\n');throw error;}
   results.push({profile,transport:config.transport||'docker-node24',...value});writeFileSync(output,JSON.stringify({suite,image,serverCpu:1,webHeap:heap,swap:false,results},null,2)+'\n');console.log(JSON.stringify({profile,id:value.id,urls:value.urls,valid:value.valid,statuses:value.statuses,p95:value.latency?.p95,hits:value.cache?.HIT,entries:value.cache?.entries}));
  };
  if(suite==='worker-only'){await run({workerOnly:true});continue;}
  // Wait through a Node24 client on the same isolated network, before any test.
  await run({urls:1,requests:1,warm:false});
  if(suite==='sizes'){await run({pattern:'sizes',urls:1000,cycles:1,concurrency:10,warm:false});}
  else if(suite.startsWith('diagnostic')){for(let repeat=0;repeat<3;repeat++){await run({urls:1,requests:500,concurrency:250,warm:false,invalidate:false,transport:'host'});await run({urls:1,requests:500,concurrency:250,warm:false,invalidate:false});}}
  else if(suite==='workers'){await run({urls:250,pattern:'mixed',requests:300,concurrency:10});await run({urls:250,pattern:'mixed',requests:300,concurrency:10,worker:true,paceMs:100});}
  else if(suite==='ttl'){await run({urls:10,requests:20,expiryWaitMs:profile.ttl===1?1600:16000});}
  else {for(const urls of [10,25,50,100,250])await run({urls,requests:urls*2,concurrency:10});await run({urls:250,pattern:'mixed',requests:300,concurrency:10});}
 }
}finally{finish();}
