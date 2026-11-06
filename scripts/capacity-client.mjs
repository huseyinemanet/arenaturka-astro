// Test client/control process. Runs outside the measured server cgroup.
import {request} from 'node:http';
import {performance} from 'node:perf_hooks';
import {readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
export async function capacityRun(config){
 const {host,port=4321}=config;if(!/^arena-capacity-\d+-web$/.test(host)&&host!=='127.0.0.1')throw Error('Local benchmark target required');
 const data=config.data||'/data',routes=JSON.parse(readFileSync(data+(config.pattern==='sizes'?'/capacity-size-routes.json':'/capacity-routes.json'))),db=new DatabaseSync(data+'/arena.sqlite');db.exec('PRAGMA busy_timeout=5000');
 const pause=ms=>new Promise(r=>setTimeout(r,ms));
 const http=(path,admin=false)=>new Promise(resolve=>{let settled=false,bytes=0,body='',received=false;const start=performance.now();const finish=value=>{if(settled)return;settled=true;resolve({ms:performance.now()-start,bytes,received,...value});};const req=request({hostname:host,port,path,agent:false,headers:{Host:'arenaturka.com','X-Forwarded-Proto':'https',...(admin?{Cookie:'arena_admin=capacity-local-session'}:{})}},res=>{received=true;res.on('data',chunk=>{bytes+=chunk.length;if(admin)body+=chunk;});res.on('end',()=>finish({status:res.statusCode,body,contentType:res.headers['content-type']||''}));res.on('error',error=>finish({status:0,error:error.code||'RESPONSE_ERROR'}));res.on('aborted',()=>finish({status:0,error:'RESPONSE_ABORTED'}));});req.setTimeout(60000,()=>req.destroy(Object.assign(Error('deadline'),{code:'CLIENT_TIMEOUT'})));req.on('error',error=>finish({status:0,error:error.code||'REQUEST_ERROR'}));req.end();});
 const metrics=async()=>{const r=await http('/api/database-capacity',true);if(r.status!==200)throw Error('Private telemetry unavailable '+r.status);return JSON.parse(r.body).performance;};
 const observers=()=>readdirSync(data).filter(x=>/^capacity-observer-\d+\.json$/.test(x)).flatMap(file=>{try{const r=JSON.parse(readFileSync(data+'/'+file));return r.phase===config.id?[r]:[];}catch{return [];}});
 const quantile=(a,p)=>a.slice().sort((x,y)=>x-y)[Math.max(0,Math.ceil(a.length*p)-1)]||0;
 if(config.workerOnly){
  try{writeFileSync(data+'/capacity-phase',config.id);const started=performance.now(),jobId=Number(db.prepare("INSERT INTO background_jobs(kind,operation,payload,created_at,updated_at) VALUES('maintenance','rebuild-search','{}',?,?)").run(Date.now(),Date.now()).lastInsertRowid);let job;
   do{await pause(100);job=db.prepare('SELECT status,processed,total FROM background_jobs WHERE id=?').get(jobId);}while(['queued','running'].includes(job.status)&&performance.now()-started<90000);
   await pause(150);return {id:config.id,valid:job.status==='succeeded',worker:job,elapsedMs:performance.now()-started,processes:observers(),statuses:{[job.status]:1}};
  }finally{db.close();}
 }
 let ready=false;for(let i=0;i<150;i++){if((await http('/robots.txt')).status===200){ready=true;break;}await pause(100);}if(!ready)throw Error('Local web not ready');
 const paths=routes.slice(0,config.urls||10);let seed=527;
 const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const schedule=Array.from({length:config.requests||paths.length*(config.cycles||2)},(_,i)=>config.pattern==='mixed'?(rand()<.8?routes[Math.floor(rand()*10)]:routes[10+Math.floor(rand()*240)]):paths[i%paths.length]);
 const load=async(plan,concurrency)=>{const values=[];let cursor=0;await Promise.all(Array.from({length:concurrency},async()=>{for(;;){const n=cursor++;if(n>=plan.length)return;values.push(await http(plan[n]));if(config.paceMs)await pause(config.paceMs);}}));return values;};
 let jobId,warmup=[];
 try{
  if(config.expiryWaitMs>=16000&&Date.now()%60000>39000)await pause(61000-Date.now()%60000);
  if(config.invalidate!==false)db.prepare("INSERT INTO settings(key,value) VALUES('capacity_nonce','1') ON CONFLICT(key) DO UPDATE SET value=CAST(value AS INTEGER)+1").run();
  if(config.warm!==false)warmup=await load(paths,Math.min(config.concurrency||10,10));
  if(config.expiryWaitMs)await pause(config.expiryWaitMs);
  if(config.worker){jobId=Number(db.prepare("INSERT INTO background_jobs(kind,operation,payload,created_at,updated_at) VALUES('maintenance','rebuild-search','{}',?,?)").run(Date.now(),Date.now()).lastInsertRowid);}
  writeFileSync(data+'/capacity-phase',config.id);await pause(150);
  const before=await metrics(),beforeObservers=observers(),started=performance.now();
  const values=await load(schedule,config.concurrency||10),elapsedMs=performance.now()-started;
  const after=await metrics();const workerAtHttpEnd=jobId?db.prepare('SELECT status,processed,total FROM background_jobs WHERE id=?').get(jobId):null;const tailStart=performance.now();let job=workerAtHttpEnd;if(jobId)while(['queued','running'].includes(job.status)&&performance.now()-tailStart<90000){await pause(200);job=db.prepare('SELECT status,processed,total FROM background_jobs WHERE id=?').get(jobId);}const workerTailMs=performance.now()-tailStart;await pause(150);const processRows=observers().map(row=>{const old=beforeObservers.find(x=>x.role===row.role);return {...row,cpuMsDuringPhase:old?(row.cpu.user+row.cpu.system-old.cpu.user-old.cpu.system)/1000:null};});
  const a=after.totals['detail-or-page']||{},b=before.totals['detail-or-page']||{};
  const cacheBefore={entries:before.htmlCache?.entries,storedBytes:before.htmlCache?.storedBytes};const cache={};for(const [key,value]of Object.entries(after.htmlCache||{}))if(typeof value==='number')cache[key]=['entries','storedBytes','storedBodyBytes','flights','waiters'].includes(key)?value:value-(before.htmlCache?.[key]||0);
  const invalid=x=>x.status!==200||!x.contentType?.startsWith('text/html');const errors=values.filter(invalid),warmupErrors=warmup.filter(invalid);const statuses=values.reduce((a,x)=>{const key=x.status||x.error;a[key]=(a[key]||0)+1;return a;},{});
  const web=processRows.find(x=>x.role==='entry.mjs'),oldWeb=beforeObservers.find(x=>x.role==='entry.mjs');const network={};for(const [k,v]of Object.entries(web?.network||{}))network[k]=v-(oldWeb?.network[k]||0);
  const totals={};for(const key of ['sqlCount','sqlMs','generationCount','generationMs'])totals[key]=(a[key]||0)-(b[key]||0);
  const healthy=errors.length===0&&warmupErrors.length===0&&(!job||job.status==='succeeded');
  return {id:config.id,pattern:config.pattern||'cyclic',urls:paths.length,concurrency:config.concurrency||10,requests:values.length,elapsedMs,valid:healthy,warmup:{requests:warmup.length,errors:warmupErrors.length},statuses,errorDetails:errors.map(x=>({code:x.error||(x.status===200?'NON_HTML':'HTTP_'+x.status),received:x.received,bytes:x.bytes})),latency:!healthy?null:{p50:quantile(values.map(x=>x.ms),.5),p95:quantile(values.map(x=>x.ms),.95),p99:quantile(values.map(x=>x.ms),.99)},bodyBytes:{min:Math.min(...values.map(x=>x.bytes)),p50:quantile(values.map(x=>x.bytes),.5),p95:quantile(values.map(x=>x.bytes),.95),max:Math.max(...values.map(x=>x.bytes))},cache,cacheBefore,totals,network,processes:processRows,worker:job,workerAtHttpEnd,workerTailMs};
 }finally{db.close();}
}
if(process.argv[1]?.endsWith('/capacity-client.mjs')){const result=await capacityRun(JSON.parse(process.argv[2]));console.log(JSON.stringify(result));}
