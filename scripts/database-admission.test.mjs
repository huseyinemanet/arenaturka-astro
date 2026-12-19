import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as pause} from 'node:timers/promises';
import {createDatabaseAdmission,databaseFailure,DatabaseAdmissionError,databaseWrites} from '../src/lib/database-admission.mjs';
const data=mkdtempSync(join(tmpdir(),'arena-database-admission-'));process.env.DATA_DIR=data;
const {db,run,one}=await import('../src/lib/db.mjs');
const {writeDatabase}=await import('../src/lib/db-write.mjs');
const {recordError,errorLogStatus,flushErrorLogs,withErrorLogging}=await import('../src/lib/error-log.mjs');
db.exec('CREATE TABLE admission_fixture(id INTEGER PRIMARY KEY,value TEXT,version INTEGER DEFAULT 1)');
const busy=()=>Object.assign(new Error('database is locked'),{code:'SQLITE_BUSY'});
async function lock(){
 const child=spawn(process.execPath,['--input-type=module','-e',`import{DatabaseSync}from'node:sqlite';const db=new DatabaseSync(${JSON.stringify(join(data,'arena.sqlite'))});db.exec('BEGIN IMMEDIATE');process.on('message',m=>{if(m==='change')db.exec("UPDATE admission_fixture SET value='external',version=2 WHERE id=10");if(m==='release'){db.exec('COMMIT');db.close();process.exit()}});process.send('locked');`],{stdio:['ignore','ignore','ignore','ipc'],env:{NODE_ENV:'test'}});
 await once(child,'message');
 return {change(){child.send('change');},async release(){if(child.exitCode===null){const closed=once(child,'exit');child.send('release');await closed;}},close(){child.kill('SIGKILL');}};
}
test('SQLite write-lock waits yield to timers and readers, retry once released and commit exactly once',async()=>{
 assert.equal(db.prepare('PRAGMA busy_timeout').get().timeout,0);
 const writer=await lock();let ticks=0;const timer=setInterval(()=>ticks++,10);
 try{
  const saved=writeDatabase(()=>run("INSERT INTO admission_fixture(id,value) VALUES(1,'saved')"));
  await pause(150);assert(ticks>=5);assert.equal(one('SELECT count(*) n FROM admission_fixture').n,0);
  await writer.release();await saved;assert.equal(one('SELECT count(*) n FROM admission_fixture WHERE id=1').n,1);
 }finally{clearInterval(timer);writer.close();}
});
test('A retry replays only a fully rolled-back transaction and rechecks captured versions',async()=>{
 let attempts=0;
 await writeDatabase(()=>{run("INSERT INTO admission_fixture(id,value) VALUES(2,'atomic')");if(++attempts===1)throw busy();});
 assert.equal(attempts,2);assert.equal(one('SELECT count(*) n FROM admission_fixture WHERE id=2').n,1);
 const failure=await writeDatabase(()=>{run("INSERT INTO admission_fixture(id,value) VALUES(20,'rollback')");return {error:'not accepted',status:503};});
 assert.equal(failure.status,503);assert.equal(one('SELECT id FROM admission_fixture WHERE id=20'),undefined);
 run("INSERT INTO admission_fixture(id,value) VALUES(10,'before')");
 const expected=one('SELECT version FROM admission_fixture WHERE id=10').version,writer=await lock();
 try{
  const saved=writeDatabase(()=>{
   if(one('SELECT version FROM admission_fixture WHERE id=10').version!==expected)return {error:'conflict',status:409};
   run("UPDATE admission_fixture SET value='stale' WHERE id=10");return {saved:true};
  });
  await pause(80);writer.change();await writer.release();assert.equal((await saved).status,409);assert.equal(one('SELECT value FROM admission_fixture WHERE id=10').value,'external');
 }finally{writer.close();}
});
test('Capacity is bounded; overflow, queued and active cancellation cannot execute later',async()=>{
 const gate=createDatabaseAdmission({capacity:3,timeoutMs:500}),a=new AbortController(),b=new AbortController();let blocked=true,executed=0;
 try{
  const first=gate.run(()=>{if(blocked)throw busy();executed++;},{signal:a.signal}).catch(e=>e.code);
  const second=gate.run(()=>executed++,{signal:b.signal}).catch(e=>e.code);
  const third=gate.run(()=>++executed);
  await assert.rejects(gate.run(()=>executed++),{code:'DATABASE_BUSY'});
  await pause(30);b.abort();a.abort();blocked=false;
  assert.equal(await first,'DATABASE_ABORTED');assert.equal(await second,'DATABASE_ABORTED');assert.equal(await third,1);assert.equal(executed,1);
  assert.equal(gate.status().counts.peakPending,3);assert.equal(gate.status().counts.rejected,1);
 }finally{gate.close();}
});
test('Deadline includes waiting and backoff, with no late write; exhausted writers recover',async()=>{
 const writer=await lock();
 try{
  const started=Date.now();await assert.rejects(writeDatabase(()=>run("INSERT INTO admission_fixture(id,value) VALUES(3,'late')"),{deadline:Date.now()+100}),{code:'DATABASE_TIMEOUT'});
  assert(Date.now()-started<500);assert.equal(one('SELECT id FROM admission_fixture WHERE id=3'),undefined);
  const c=new AbortController(),pending=writeDatabase(()=>run("INSERT INTO admission_fixture(id,value) VALUES(4,'cancelled')"),{signal:c.signal}).catch(e=>e.code);
  await pause(40);c.abort();assert.equal(await pending,'DATABASE_ABORTED');await writer.release();
  await writeDatabase(()=>run("INSERT INTO admission_fixture(id,value) VALUES(5,'recovered')"));await pause(80);
  assert.equal(one('SELECT count(*) n FROM admission_fixture WHERE id IN(3,4)').n,0);assert(one('SELECT id FROM admission_fixture WHERE id=5'));
 }finally{writer.close();}
});
test('Non-busy failures are never replayed; promise callbacks and expired/aborted work are rejected',async()=>{
 const gate=createDatabaseAdmission();let calls=0;
 try{
  await assert.rejects(gate.run(()=>{calls++;throw new Error('fixture');}),/fixture/);assert.equal(calls,1);
  const c=new AbortController();c.abort();await assert.rejects(gate.run(()=>calls++,{signal:c.signal}),{code:'DATABASE_ABORTED'});
  await assert.rejects(gate.run(()=>calls++,{deadline:Date.now()-1}),{code:'DATABASE_TIMEOUT'});assert.equal(calls,1);
  await assert.rejects(writeDatabase(()=>Promise.resolve(1)),/must be synchronous/);assert.equal(db.isTransaction,false);
  await assert.rejects(gate.run(async()=>{calls++;}),/must be synchronous/);
  await assert.rejects(writeDatabase(async()=>{calls++;}),/must be synchronous/);assert.equal(calls,1);
  assert.equal(databaseFailure(new DatabaseAdmissionError('DATABASE_TIMEOUT')).status,503);assert.equal(databaseFailure(busy()).status,503);assert.equal(databaseFailure(new Error('other')),null);
 }finally{gate.close();}
});
test('Error logging never waits for SQLite in the HTTP response; bounded overflow/timeouts are observable and recover',async()=>{
 const writer=await lock(),request=new Request('https://arenaturka.com/absent?token=hidden');
 try{
  const start=Date.now();for(let i=0;i<200;i++)recordError({request,message:'token=hidden password=hidden fixture'});
  assert(Date.now()-start<150);assert(errorLogStatus().counts.rejected>=72);assert(errorLogStatus().active+errorLogStatus().waiting<=128);
  const context={request,locals:{}};
  const response=await withErrorLogging(context,async()=>new Response('missing',{status:404}));assert.equal(response.status,404);assert(Date.now()-start<300);
  let timer=false;setTimeout(()=>timer=true,20);await flushErrorLogs();assert(timer);assert(errorLogStatus().counts.timeouts>0);assert.equal(errorLogStatus().lastFailure.reason,'timeout');assert.equal(errorLogStatus().lastFailure.sqliteCode,null);assert.equal(one('SELECT count(*) n FROM error_logs').n,0);
  await writer.release();recordError({request,message:'token=hidden recovery'});await flushErrorLogs();
  const row=one('SELECT * FROM error_logs');assert(row);assert(!JSON.stringify(row).includes('hidden'));
 }finally{writer.close();}
});
test.after(async()=>{await flushErrorLogs();databaseWrites.close();db.close();rmSync(data,{recursive:true,force:true});});

test('write timing reports only numeric wait and attempt samples including retries',async()=>{
 const gate=createDatabaseAdmission();
 let calls=0;
 assert.equal(gate.status().timing.samples,0);
 await gate.run(()=>{if(!calls++)throw busy();return 'private-value';});
 const report=gate.status().timing;
 assert.equal(calls,2);
 assert.equal(report.samples,1);
 assert.ok(report.waitMs.p95>=10);
 assert.ok(report.attemptMs.max>=0);
 assert.equal(JSON.stringify(report).includes('private-value'),false);
 report.waitMs.max=-1;
 assert.ok(gate.status().timing.waitMs.max>0);
 gate.close();
});
