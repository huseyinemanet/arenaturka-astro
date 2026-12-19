import {AsyncLocalStorage} from 'node:async_hooks';
export const DATABASE_LIMITS=Object.freeze({capacity:32,timeoutMs:1000,maxAttempts:12});
export class DatabaseAdmissionError extends Error{
 constructor(code){super('Database temporarily unavailable');this.name='DatabaseAdmissionError';this.code=code;}
}
export const isDatabaseBusy=error=>error?.code==='SQLITE_BUSY'||error?.code==='SQLITE_LOCKED'||(error?.code==='ERR_SQLITE_ERROR'&&[5,6].includes(Number(error.errcode)&255));
export function databaseFailure(error){
 if(!(error instanceof DatabaseAdmissionError)&&!isDatabaseBusy(error))return null;
 return {status:error.code==='DATABASE_ABORTED'?499:503,error:error.code==='DATABASE_ABORTED'?'İstek iptal edildi.':'Veritabanı şu anda meşgul. Birkaç saniye sonra yeniden dene.',retryAfter:1};
}
const requests=new AsyncLocalStorage();
export const withDatabaseRequest=(request,callback)=>requests.run({signal:request.signal},callback);
export const withDatabaseAuthorization=(authorize,callback)=>requests.run({...requests.getStore(),authorize},callback);
// Callbacks must be synchronous and atomic: either one statement or a complete
// transaction that rolls back on failure. Never replay HTTP/network operations.
// Numeric samples only. Sorting happens solely when private health is read.
function writeTimings(){
 const wait=new Float64Array(512),work=new Float64Array(512);
 let next=0,size=0;
 function stats(values){
  if(!size)return {p50:0,p95:0,max:0};
  const sorted=values.slice(0,size).sort();
  const at=q=>Math.round(sorted[Math.ceil(size*q)-1]*100)/100;
  return {p50:at(.5),p95:at(.95),max:at(1)};
 }
 return {
  record(job){
   wait[next]=Math.max(0,performance.now()-job.acceptedAt-job.workMs);
   work[next]=job.workMs;
   next=(next+1)%wait.length;
   size=Math.min(size+1,wait.length);
  },
  read:()=>({samples:size,waitMs:stats(wait),attemptMs:stats(work)})
 };
}
export function createDatabaseAdmission({capacity=32,timeoutMs=1000,maxAttempts=12}={}){
 if(!Number.isSafeInteger(capacity)||capacity<1||capacity>128||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>2000||!Number.isSafeInteger(maxAttempts)||maxAttempts<1||maxAttempts>20)throw new Error('Invalid database admission limits');
 const timings=writeTimings();
 const queue=[];let active=null,scheduled=null,closed=false;
 const counts={accepted:0,rejected:0,completed:0,retries:0,timeouts:0,cancelled:0,failed:0,peakPending:0};
 const status=()=>({active:active?1:0,waiting:queue.length,limits:{capacity,timeoutMs,maxAttempts},counts:{...counts},timing:timings.read()});
 function check(job){if(job.signal?.aborted)throw new DatabaseAdmissionError('DATABASE_ABORTED');if(Date.now()>=job.deadline)throw new DatabaseAdmissionError('DATABASE_TIMEOUT');}
 function finish(job,error,value){
  if(active===job){active=null;clearTimeout(scheduled);scheduled=null;}else{const i=queue.indexOf(job);if(i<0)return;queue.splice(i,1);}
  timings.record(job);
  clearTimeout(job.timer);job.signal?.removeEventListener('abort',job.abort);job.callback=null;
  if(error){if(error.code==='DATABASE_TIMEOUT')counts.timeouts++;else if(error.code==='DATABASE_ABORTED')counts.cancelled++;else counts.failed++;job.reject(error);}else{counts.completed++;job.resolve(value);}
  pump();
 }
 function attempt(){
  scheduled=null;const job=active;if(!job)return;
  try{
   check(job);
   job.attempts++;
   const start=performance.now();
   let value;
   try{job.authorize?.();value=job.callback();}
   finally{job.workMs+=performance.now()-start;}
   if(value&&typeof value.then==='function'){void value.catch(()=>{});throw new Error('Database callbacks must be synchronous');}finish(job,null,value);}
  catch(error){
   if(isDatabaseBusy(error)&&job.attempts<maxAttempts&&Date.now()<job.deadline&&!job.signal?.aborted){counts.retries++;scheduled=setTimeout(attempt,Math.min(100,10*2**Math.min(job.attempts,4)));}
   else finish(job,isDatabaseBusy(error)?new DatabaseAdmissionError('DATABASE_TIMEOUT'):error);
  }
 }
 function pump(arrival=false){
  if(active||scheduled||closed||!queue.length)return;
  const job=active=queue.shift();
  // An idle authorized writer can otherwise lose its entire deadline to
  // an unrelated synchronous read before the next timers phase. Yield to
  // the caller for cancellation, without yielding to the next socket.
  // Drain queued jobs on timers as before, so a backlog cannot monopolize I/O.
  if(arrival&&job.authorize){
   queueMicrotask(()=>{if(active===job)attempt();});
  }else scheduled=setTimeout(attempt,0);
 }
 function run(callback,options={}){
  if(callback.constructor.name==='AsyncFunction')return Promise.reject(new Error('Database callbacks must be synchronous'));
  const scope=requests.getStore()||{},signal=Object.hasOwn(options,'signal')?options.signal:scope.signal,deadline=Math.min(options.deadline??Infinity,Date.now()+timeoutMs);
  return new Promise((resolve,reject)=>{
   if(closed){reject(new DatabaseAdmissionError('DATABASE_UNAVAILABLE'));return;}
   if(signal?.aborted){reject(new DatabaseAdmissionError('DATABASE_ABORTED'));return;}
   if(Date.now()>=deadline){reject(new DatabaseAdmissionError('DATABASE_TIMEOUT'));return;}
   if(queue.length+(active?1:0)>=capacity){counts.rejected++;reject(new DatabaseAdmissionError('DATABASE_BUSY'));return;}
   const job={acceptedAt:performance.now(),workMs:0,callback,signal,deadline,authorize:Object.hasOwn(options,'authorize')?options.authorize:scope.authorize,resolve,reject,attempts:0,timer:null,abort:null};
   job.abort=()=>finish(job,new DatabaseAdmissionError('DATABASE_ABORTED'));
   job.timer=setTimeout(()=>finish(job,new DatabaseAdmissionError('DATABASE_TIMEOUT')),Math.max(1,deadline-Date.now()));
   signal?.addEventListener('abort',job.abort,{once:true});counts.accepted++;queue.push(job);counts.peakPending=Math.max(counts.peakPending,queue.length+(active?1:0));pump(true);
  });
 }
 return {run,status,close(){closed=true;clearTimeout(scheduled);scheduled=null;if(active)finish(active,new DatabaseAdmissionError('DATABASE_ABORTED'));for(const job of [...queue])finish(job,new DatabaseAdmissionError('DATABASE_ABORTED'));}};
}
export const databaseWrites=createDatabaseAdmission();
export const retryDatabaseWrite=(callback,options)=>databaseWrites.run(callback,options);
export const databaseWriteStatus=()=>databaseWrites.status();
