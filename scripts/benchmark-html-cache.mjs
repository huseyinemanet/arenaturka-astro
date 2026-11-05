// Local Docker only; no remote URL option. Never runs workers or external mail.
// SOURCE_SQLITE must be a consistent, offline snapshot; it is mounted read-only.
// Usage: node scripts/benchmark-html-cache.mjs SOURCE_SQLITE BASELINE_ROOT OUTPUT_JSON
import {execFileSync} from 'node:child_process';
import {request} from 'node:http';
import {mkdtempSync,writeFileSync,rmSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {performance} from 'node:perf_hooks';
const [source,baseline,output]=process.argv.slice(2);if(!output)throw Error('Need local source SQLite, baseline checkout and output JSON');
const root=resolve('.'),scratch=mkdtempSync(join(tmpdir(),'arena-cache-bench-')),tag='arena-2c-'+process.pid;
const image='node:24.22.2-bookworm-slim',results=[];let container,volume;
const modes=(process.env.ARENA_BENCH_MODES||'baseline,off,on').split(','),levels=(process.env.ARENA_BENCH_CONCURRENCY||'10,50,100,250').split(',').map(Number),patterns=(process.env.ARENA_BENCH_PATTERNS||'same,diverse').split(','),single=process.env.ARENA_BENCH_SINGLE==='1',telemetry=process.env.ARENA_BENCH_PERFORMANCE||'1';
if(modes.some(x=>!['baseline','off','on'].includes(x))||levels.some(x=>![1,10,50,100,250].includes(x))||patterns.some(x=>!['same','diverse'].includes(x)))throw Error('Invalid benchmark scenario');
const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:8*1024*1024}).trim();
const http=(port,path,admin=false)=>new Promise(resolve=>{const start=performance.now();const req=request({hostname:'127.0.0.1',port,path,agent:false,headers:{Host:'arenaturka.com','X-Forwarded-Proto':'https',...(admin?{Cookie:'arena_admin=local-benchmark-session'}:{})}},res=>{let body='';res.on('data',chunk=>{if(admin)body+=chunk;});res.on('end',()=>resolve({ms:performance.now()-start,status:res.statusCode,body}));res.on('error',()=>resolve({ms:performance.now()-start,status:0}));});req.setTimeout(60000,()=>req.destroy());req.on('error',error=>resolve({ms:performance.now()-start,status:0,errorCode:error.code||'UNKNOWN'}));req.end();});
writeFileSync(join(scratch,'setup.mjs'),`import {db} from '/app/src/lib/db.mjs';import {createHash} from 'node:crypto';
const id=Number(db.prepare('SELECT COALESCE(MAX(id),0)+1 n FROM admins').get().n);db.prepare("INSERT INTO admins VALUES(?,'local-benchmark','unused')").run(id);db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(createHash('sha256').update('local-benchmark-session').digest('hex'),id,'local-only',Math.floor(Date.now()/1000)+86400);
const routes=db.prepare("SELECT '/'||p.slug route FROM posts p WHERE p.status='published' AND NOT EXISTS(SELECT 1 FROM pages WHERE slug=p.slug) AND NOT EXISTS(SELECT 1 FROM post_slug_history WHERE slug=p.slug) ORDER BY p.created_at DESC,p.id DESC LIMIT 300").all().map(x=>x.route);console.log(JSON.stringify(routes));db.close();`);
const cleanup=()=>{if(container){try{docker('rm','-f',container);}catch{}container=null;}if(volume){try{docker('volume','rm',volume);}catch{}volume=null;}};
const cgroup=()=>{try{return JSON.parse(docker('exec',container,'node','-e',`const fs=require('fs');const cpu=fs.readFileSync('/sys/fs/cgroup/cpu.stat','utf8').match(/usage_usec (\\d+)/)[1];const rss=fs.readFileSync('/proc/1/status','utf8').match(/VmRSS:\\s+(\\d+)/)?.[1];console.log(JSON.stringify({cpuUs:Number(cpu),rssBytes:Number(rss)*1024,peakBytes:Number(fs.readFileSync('/sys/fs/cgroup/memory.peak')),events:fs.readFileSync('/sys/fs/cgroup/memory.events','utf8')}))`));}catch{return {};}};
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{cleanup();try{docker('network','rm',tag);}catch{}rmSync(scratch,{recursive:true,force:true});process.exit(130);});
const percentile=(values,p)=>values.slice().sort((a,b)=>a-b)[Math.max(0,Math.ceil(values.length*p)-1)]||0;
try{
 docker('network','create','--opt','com.docker.network.bridge.enable_ip_masquerade=false',tag);
 for(const mode of modes)for(const concurrency of levels)for(const pattern of patterns){
  cleanup();container=tag+'-web';volume=tag+'-data';docker('volume','create',volume);
  const app=mode==='baseline'?realpathSync(baseline):root;
  const mounts=['dist','src','scripts','package.json'].flatMap(path=>['-v',join(app,path)+':/app/'+path+':ro']);
  const args=['run','-d','--name',container,'--network',tag,'--memory','384m','--memory-swap','384m','--cpus','1','--pids-limit','128','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--tmpfs','/tmp:rw,size=16m','-p','127.0.0.1::4321','-v',volume+':/data','-v',realpathSync(source)+':/fixture.sqlite:ro','-v',scratch+':/bench:ro','-v',join(root,'node_modules')+':/app/node_modules:ro',...mounts,'-w','/app','-e','DATA_DIR=/data','-e','SITE_ENV=production','-e','PUBLIC_SITE_URL=https://arenaturka.com','-e','ARENA_PERFORMANCE='+telemetry,'-e','ARENA_HTML_CACHE='+(mode==='on'?'1':'0'),'-e','HOST=0.0.0.0','-e','PORT=4321','-e','NODE_OPTIONS=--max-old-space-size=256',image,'sh','-c','cp /fixture.sqlite /data/arena.sqlite && node /bench/setup.mjs > /data/routes.json && ARENA_SCHEMA_PREPARED=1 exec node dist/server/entry.mjs'];
  docker(...args);let binding;for(let i=0;i<50;i++){binding=JSON.parse(docker('inspect',container))[0];if(binding.NetworkSettings.Ports['4321/tcp']?.length)break;await new Promise(r=>setTimeout(r,100));}if(!binding.NetworkSettings.Ports['4321/tcp']?.length)throw Error('No local port: '+docker('logs',container));const port=Number(binding.NetworkSettings.Ports['4321/tcp'][0].HostPort);let ready=false;
  for(let i=0;i<150;i++){if((await http(port,'/robots.txt')).status===200){ready=true;break;}await new Promise(r=>setTimeout(r,100));}
  if(!ready)throw Error('Local runtime failed: '+docker('logs',container).slice(-1800));
  const routes=JSON.parse(docker('exec',container,'cat','/data/routes.json')),paths=pattern==='same'?[routes[0]]:routes.slice(0,Math.max(10,concurrency));
  for(const phase of ['cold','warm','invalidated']){
   if(phase==='invalidated')docker('exec',container,'node','--input-type=module','-e',"import {DatabaseSync} from 'node:sqlite';const db=new DatabaseSync('/data/arena.sqlite');db.prepare(\"INSERT INTO settings(key,value) VALUES('benchmark_invalidation','1') ON CONFLICT(key) DO UPDATE SET value=CAST(value AS INTEGER)+1\").run();db.close();");
   const before=JSON.parse((await http(port,'/api/database-capacity',true)).body).performance,resourceBefore=cgroup();
   const count=single?1:Math.max(100,concurrency*2),responses=[];let cursor=0;const started=performance.now();
   await Promise.all(Array.from({length:concurrency},async()=>{for(;;){const n=cursor++;if(n>=count)return;responses.push(await http(port,paths[n%paths.length]));}}));
   const elapsedMs=performance.now()-started,probe=await http(port,'/api/database-capacity',true),after=probe.status===200?JSON.parse(probe.body).performance:{},resourceAfter=cgroup();
   const samples=after.routes?.['detail-or-page']||[],b=before.totals?.['detail-or-page'],a=after.totals?.['detail-or-page'];
   const cache={};for(const [key,value]of Object.entries(after.htmlCache||{}))if(typeof value==='number')cache[key]=['entries','storedBytes','storedBodyBytes','flights','waiters'].includes(key)?value:value-(before.htmlCache?.[key]||0);
   const row={mode,concurrency,pattern,phase,requests:count,p50Ms:percentile(responses.map(r=>r.ms),.5),p95Ms:percentile(responses.map(r=>r.ms),.95),p99Ms:percentile(responses.map(r=>r.ms),.99),errors:responses.filter(r=>r.status!==200).length,statusCounts:responses.reduce((all,r)=>{const key=r.status||r.errorCode||'NETWORK';all[key]=(all[key]||0)+1;return all;},{}),elapsedMs,sqlPerRequest:a?(a.sqlCount-(b?.sqlCount||0))/count:samples.reduce((s,x)=>s+x.sqlCount,0)/samples.length,sqlMsPerRequest:a?(a.sqlMs-(b?.sqlMs||0))/count:samples.reduce((s,x)=>s+x.sqlMs,0)/samples.length,sqlMethod:a?'cumulative delta':'last 128 request samples',cpuMs:(resourceAfter.cpuUs-resourceBefore.cpuUs)/1000,rssMiB:resourceAfter.rssBytes/1048576,cgroupPeakMiB:resourceAfter.peakBytes/1048576,memoryEvents:resourceAfter.events,heapMiB:after.process?.heapUsed/1048576,eventLoopP95Ms:after.eventLoop?.p95Ms,cache};results.push(row);writeFileSync(output,JSON.stringify({image,memoryMiB:384,cpus:1,heapLimitMiB:256,workers:false,singleRequestPhases:single,telemetry,httpConnections:'fresh socket per request, no keep-alive reuse',eventLoopScope:'cumulative since process start',results},null,2)+'\n');console.log(JSON.stringify({mode,concurrency,pattern,phase,p95Ms:Math.round(row.p95Ms),errors:row.errors,rssMiB:Math.round(row.rssMiB),hits:cache.HIT}));
   if(probe.status!==200)break; // Stop only if the runtime is no longer observable.
  }
 }
}finally{cleanup();try{docker('network','rm',tag);}catch{}rmSync(scratch,{recursive:true,force:true});}
