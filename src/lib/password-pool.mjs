import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {resolve,join} from 'node:path';
import {writeFile,rename} from 'node:fs/promises';
export const PASSWORD_LIMITS=Object.freeze({active:1,waiting:8,timeoutMs:2500});
export class PasswordCapacityError extends Error{
 constructor(code){super('Password service unavailable');this.name='PasswordCapacityError';this.code=code;}
}
export function passwordFailure(error){
 if(!(error instanceof PasswordCapacityError))return null;
 return {status:error.code==='PASSWORD_ABORTED'?499:503,error:error.code==='PASSWORD_ABORTED'?'İstek iptal edildi.':'Giriş hizmeti şu anda yoğun veya geçici olarak kullanılamıyor. Birkaç saniye sonra yeniden dene.',retryAfter:1};
}
export function checkPasswordRequest(signal,deadline=Infinity){
 if(signal?.aborted)throw new PasswordCapacityError('PASSWORD_ABORTED');
 if(Date.now()>=deadline)throw new PasswordCapacityError('PASSWORD_TIMEOUT');
}
export function createPasswordPool({workerFile=resolve('scripts/password-worker.mjs'),maxQueue=PASSWORD_LIMITS.waiting,timeoutMs=PASSWORD_LIMITS.timeoutMs,managed=false,healthFile=null}={}){
 if(!Number.isSafeInteger(maxQueue)||maxQueue<0||maxQueue>8||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>2500)throw new Error('Invalid password capacity limits');
 let child=null,ready=false,terminating=false,active=null,closed=false,restartTimer=null,healthTimer=null,writing=false;
 const queue=[],restarts=[];
 const counts={accepted:0,rejected:0,completed:0,cancelled:0,timeouts:0,crashes:0,peakWaiting:0,peakActive:0};
 const status=()=>({webPid:process.pid,pid:child?.pid||0,ready,active:active?1:0,waiting:queue.length,limits:{active:1,waiting:maxQueue,timeoutMs},counts:{...counts},heartbeat:Date.now()});
 function settle(job,error,value){
  clearTimeout(job.timer);job.signal?.removeEventListener('abort',job.abort);
  job.payload=null;
  if(error){if(error.code==='PASSWORD_ABORTED')counts.cancelled++;if(error.code==='PASSWORD_TIMEOUT')counts.timeouts++;job.reject(error);}else{counts.completed++;job.resolve(value);}
 }
 function finish(error,value){const job=active;if(!job)return;active=null;settle(job,error,value);dispatch();}
 function retire(){if(child){terminating=true;ready=false;child.kill('SIGKILL');}}
 function cancel(job,code){
  const index=queue.indexOf(job);
  if(index>=0)queue.splice(index,1);
  else if(active===job){active=null;retire();}else return;
  settle(job,new PasswordCapacityError(code));dispatch();
 }
 function scheduleStart(){
  if(closed||restartTimer||(!managed&&!active&&!queue.length))return;
  const now=Date.now();while(restarts.length&&restarts[0]<now-10000)restarts.shift();
  const delay=restarts.length>=5?Math.max(100,10000-(now-restarts[0])):100;
  restartTimer=setTimeout(()=>{restartTimer=null;start();dispatch();},delay);restartTimer.unref();
 }
 function start(){
  if(closed||child||restartTimer)return;
  restarts.push(Date.now());
  // IPC carries only this one bounded job. Child has no application credentials.
  const current=spawn(process.execPath,['--max-old-space-size=32',workerFile],{stdio:['ignore','ignore','ignore','ipc'],env:{NODE_ENV:'production'}});
  child=current;ready=false;terminating=false;current.unref();current.channel?.unref();
  current.on('message',message=>{
   if(child!==current||terminating)return;
   if(message?.ready){ready=true;dispatch();if(managed)void writeHealth();return;}
   if(!active||message?.id!==active.id)return;
   try{checkPasswordRequest(active.signal,active.deadline);}catch(error){finish(error);return;}
   if(message.error){finish(new PasswordCapacityError(message.error==='timeout'?'PASSWORD_TIMEOUT':'PASSWORD_UNAVAILABLE'));return;}
   if((active.operation.startsWith('hash-')&&!/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(message.value))||(active.operation.startsWith('verify-')&&typeof message.value!=='boolean')){retire();finish(new PasswordCapacityError('PASSWORD_UNAVAILABLE'));return;}
   finish(null,message.value);
  });
  current.on('error',()=>{if(child===current)retire();});
  current.on('close',()=>{
   if(child!==current)return;
   child=null;ready=false;terminating=false;
   if(active){counts.crashes++;const job=active;active=null;settle(job,new PasswordCapacityError('PASSWORD_UNAVAILABLE'));}
   scheduleStart();
  });
 }
 function dispatch(){
  if(closed||terminating)return;
  if(!active&&queue.length){active=queue.shift();counts.peakActive=Math.max(counts.peakActive,1);}
  counts.peakWaiting=Math.max(counts.peakWaiting,queue.length);
  if(!active){if(managed&&!child)start();return;}
  if(!child)start();
  if(ready&&!active.sent){
   active.sent=true;
   try{const target=child;target.send({id:active.id,operation:active.operation,payload:active.payload,deadline:active.deadline},error=>{if(error&&child===target)retire();});}catch{retire();}
  }
 }
 const run=(operation,payload,{signal,deadline=Infinity}={})=>new Promise((resolveJob,reject)=>{
  try{checkPasswordRequest(signal,deadline);}catch(error){reject(error);return;}
  if(closed){reject(new PasswordCapacityError('PASSWORD_UNAVAILABLE'));return;}
  if((active||terminating||restartTimer)&&queue.length>=maxQueue){counts.rejected++;reject(new PasswordCapacityError('PASSWORD_BUSY'));return;}
  if(typeof payload?.password!=='string'||payload.password.length>(operation.endsWith('member')?128:512)){reject(new PasswordCapacityError('PASSWORD_UNAVAILABLE'));return;}
  const job={id:randomUUID(),operation,payload,signal,deadline:Math.min(deadline,Date.now()+timeoutMs),sent:false,resolve:resolveJob,reject,timer:null,abort:null};
  job.abort=()=>cancel(job,'PASSWORD_ABORTED');job.timer=setTimeout(()=>cancel(job,'PASSWORD_TIMEOUT'),Math.max(1,job.deadline-Date.now()));
  counts.accepted++;queue.push(job);signal?.addEventListener('abort',job.abort,{once:true});
  if(signal?.aborted)job.abort();else dispatch();
 });
 async function writeHealth(){
  if(writing||!healthFile)return;writing=true;
  const temp=healthFile+'.'+process.pid+'.pending';
  try{await writeFile(temp,JSON.stringify(status()),{mode:0o600});await rename(temp,healthFile);}catch{}finally{writing=false;}
 }
 const close=()=>{
  closed=true;clearTimeout(restartTimer);clearInterval(healthTimer);
  for(const job of [...queue])cancel(job,'PASSWORD_ABORTED');
  if(active)cancel(active,'PASSWORD_ABORTED');retire();
 };
 if(managed){start();void writeHealth();healthTimer=setInterval(()=>void writeHealth(),2000);healthTimer.unref();process.once('exit',()=>{closed=true;child?.kill('SIGKILL');});}
 return {run,status,close};
}
let shared;
export function passwordPool(){
 if(!shared)shared=createPasswordPool({managed:process.env.ARENA_PASSWORD_MANAGED==='1',healthFile:process.env.ARENA_PASSWORD_MANAGED==='1'?join(process.env.ARENA_PASSWORD_HEALTH_DIR||process.env.DATA_DIR||'./data','.password-worker-health.json'):null});
 return shared;
}
export const passwordPoolStatus=()=>passwordPool().status();
export const runPassword=(operation,payload,options)=>passwordPool().run(operation,payload,options);
if(process.env.ARENA_PASSWORD_MANAGED==='1')passwordPool();
