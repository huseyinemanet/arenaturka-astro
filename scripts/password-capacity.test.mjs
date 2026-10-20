import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {scryptSync} from 'node:crypto';
import {setTimeout as pause} from 'node:timers/promises';
import {createPasswordPool,PasswordCapacityError} from '../src/lib/password-pool.mjs';
const directory=mkdtempSync(join(tmpdir(),'arena-password-capacity-'));
const fake=join(directory,'worker.mjs');
writeFileSync(fake,`import {computePassword} from ${JSON.stringify(new URL('../src/lib/password-compute.mjs',import.meta.url).href)};
process.on('disconnect',()=>process.exit());process.on('message',m=>{if(m.payload.password==='hang')Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,60000);setTimeout(()=>{try{process.send({id:m.id,value:computePassword(m.operation,m.payload)})}catch{process.send({id:m.id,error:'invalid-input'})}},m.payload.password==='delay'?180:0)});process.send({ready:true});`);
const outcome=promise=>promise.then(value=>({value}),error=>({code:error.code}));
const pools=[];function pool(options={}){const p=createPasswordPool(options);pools.push(p);return p;}
async function until(predicate){for(let i=0;i<100;i++){if(predicate())return;await pause(10);}throw Error('Pool did not reach expected state');}
test('Existing legacy/member hashes and costs remain compatible; every calculation runs in a separate PID',async()=>{
 const p=pool(),salt='1'.repeat(32),password='synthetic password 123';
 for(const [kind,N] of [['legacy',16384],['member',32768]]){
  const expected=salt+':'+scryptSync(password,salt,64,{N,r:8,p:1,maxmem:64*1024*1024}).toString('hex');
  assert.equal(await p.run('hash-'+kind,{password,salt}),expected);
  assert.equal(await p.run('verify-'+kind,{password,stored:expected}),true);
  assert.equal(await p.run('verify-'+kind,{password:'wrong',stored:expected}),false);
  assert.equal(await p.run('verify-'+kind,{password,stored:'malformed'}),false);
 }
 assert(p.status().pid>0&&p.status().pid!==process.pid);p.close();
});
test('Admin and member work share one active slot and exactly eight waiting slots; overflow is rejected promptly',async()=>{
 const p=pool({workerFile:fake}),pending=[];
 for(let i=0;i<9;i++)pending.push(outcome(p.run(i%2?'verify-member':'verify-legacy',{password:'delay'})));
 const start=performance.now();assert.deepEqual(await outcome(p.run('verify-member',{password:'delay'})),{code:'PASSWORD_BUSY'});assert(performance.now()-start<500);
 assert.equal(p.status().active,1);assert.equal(p.status().waiting,8);
 assert(!JSON.stringify(p.status()).includes('password'));p.close();await Promise.all(pending);
});
test('Queued cancellation releases its slot immediately; active cancellation kills its process and a new job recovers',async()=>{
 const p=pool({workerFile:fake}),running=new AbortController(),queued=new AbortController();
 const first=outcome(p.run('verify-member',{password:'hang'},{signal:running.signal}));await until(()=>p.status().ready);
 const old=p.status().pid;const second=outcome(p.run('verify-legacy',{password:'delay'},{signal:queued.signal}));assert.equal(p.status().waiting,1);
 queued.abort();assert.deepEqual(await second,{code:'PASSWORD_ABORTED'});assert.equal(p.status().waiting,0);
 running.abort();assert.deepEqual(await first,{code:'PASSWORD_ABORTED'});
 assert.equal(await p.run('verify-member',{password:'wrong'}),false);assert.notEqual(p.status().pid,old);assert.equal(p.status().counts.cancelled,2);p.close();
});
test('Deadlines cover waiting time as well as active CPU work and recover after a hung child',async()=>{
 const p=pool({workerFile:fake,timeoutMs:500}),first=outcome(p.run('verify-member',{password:'hang'}));
 const second=outcome(p.run('verify-legacy',{password:'delay'},{deadline:Date.now()+60}));
 assert.deepEqual(await second,{code:'PASSWORD_TIMEOUT'});assert.equal(p.status().waiting,0);
 assert.deepEqual(await first,{code:'PASSWORD_TIMEOUT'});assert.equal(await p.run('verify-member',{password:'wrong'}),false);p.close();
});
test('A killed worker rejects only its active request, preserves bounded waiters and recovers without a web restart',async()=>{
 const p=pool({workerFile:fake}),first=outcome(p.run('verify-member',{password:'hang'}));await until(()=>p.status().ready);
 const old=p.status().pid,second=outcome(p.run('verify-legacy',{password:'wrong'}));process.kill(old,'SIGKILL');
 assert.deepEqual(await first,{code:'PASSWORD_UNAVAILABLE'});assert.deepEqual(await second,{value:false});assert.notEqual(p.status().pid,old);p.close();
});
test('Child CPU blocking leaves the parent event loop responsive, and aborted work is never computed later',async()=>{
 const p=pool({workerFile:fake}),controller=new AbortController(),job=outcome(p.run('verify-member',{password:'hang'},{signal:controller.signal}));await until(()=>p.status().ready);
 let tick=false;setTimeout(()=>{tick=true;},0);await pause(30);assert(tick);assert.equal(p.status().active,1);
 controller.abort();assert.deepEqual(await job,{code:'PASSWORD_ABORTED'});assert.equal(p.status().counts.completed,0);p.close();
});
test('Already-aborted requests and expired deadlines never consume capacity or start a child',async()=>{
 const p=pool(),controller=new AbortController();controller.abort();
 assert.deepEqual(await outcome(p.run('hash-member',{password:'secret'},{signal:controller.signal})),{code:'PASSWORD_ABORTED'});
 assert.deepEqual(await outcome(p.run('hash-member',{password:'secret'},{deadline:Date.now()-1})),{code:'PASSWORD_TIMEOUT'});
 assert.equal(p.status().pid,0);assert.equal(p.status().counts.accepted,0);p.close();
});
test('Computation cannot be imported into the web process and invalid capacity configuration is rejected',async()=>{
 await assert.rejects(import('../src/lib/password-compute.mjs'),/isolated IPC child/);
 assert.throws(()=>createPasswordPool({maxQueue:9}),/capacity limits/);assert.throws(()=>createPasswordPool({timeoutMs:0}),/capacity limits/);
});
test.after(()=>{for(const p of pools)p.close();rmSync(directory,{recursive:true,force:true});});
