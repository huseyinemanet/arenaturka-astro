import test from 'node:test';
import assert from 'node:assert/strict';
import {createDatabaseAdmission,withDatabaseRequest,withDatabaseAuthorization} from '../src/lib/database-admission.mjs';
import {AdminAuthorizationError,adminUnauthorized} from '../src/lib/admin-authorization.mjs';

test('Every queued write and lock retry rechecks the captured administrator; revoked work never executes',async()=>{
 const admission=createDatabaseAdmission({timeoutMs:1000}),request=new Request('https://arenaturka.com/api/manage');
 let valid=true,writes=0,attempts=0;
 try{
  const queued=withDatabaseRequest(request,()=>withDatabaseAuthorization(()=>{if(!valid)throw new AdminAuthorizationError();},()=>admission.run(()=>{writes++;})));
  valid=false;await assert.rejects(queued,AdminAuthorizationError);assert.equal(writes,0);
  valid=true;
  const retried=withDatabaseRequest(request,()=>withDatabaseAuthorization(()=>{if(!valid)throw new AdminAuthorizationError();},()=>admission.run(()=>{
   attempts++;valid=false;const error=new Error('busy');error.code='SQLITE_BUSY';throw error;
  })));
  await assert.rejects(retried,AdminAuthorizationError);assert.equal(attempts,1);
  const unguarded=await withDatabaseAuthorization(()=>{throw new AdminAuthorizationError();},()=>admission.run(()=>42,{authorize:null}));
  assert.equal(unguarded,42);assert.equal(adminUnauthorized().status,401);
 }finally{admission.close();}
});

test('Authorization reads that encounter SQLite contention share the same bounded attempt count',async()=>{
 const admission=createDatabaseAdmission({maxAttempts:2,timeoutMs:1000});let checks=0,writes=0;
 try{
  await assert.rejects(withDatabaseAuthorization(()=>{checks++;const error=new Error('busy authorization read');error.code='SQLITE_BUSY';throw error;},()=>admission.run(()=>{writes++;})),error=>error.code==='DATABASE_TIMEOUT');
  assert.equal(checks,2);assert.equal(writes,0);assert.equal(admission.status().counts.retries,1);
 }finally{admission.close();}
});

test('idle authorized writes start before the next socket callback and keep FIFO order', async()=>{
 const admission=createDatabaseAdmission(),events=[];
 try{
  const first=withDatabaseAuthorization(()=>events.push('check'),()=>admission.run(()=>events.push('write')));
  const second=admission.run(()=>events.push('next'));
  assert.deepEqual(events,[]);
  await Promise.resolve();
  assert.deepEqual(events,['check','write']);
  await Promise.all([first,second]);
  assert.deepEqual(events,['check','write','next']);
 }finally{admission.close();}
});

test('an aborted microtask cannot run the replacement write or skip its authorization',async()=>{
 const admission=createDatabaseAdmission(),controller=new AbortController();
 const events=[];
 try{
  const cancelled=admission.run(()=>events.push('cancelled'),{signal:controller.signal,authorize:()=>events.push('invalid')});
  const rejection=assert.rejects(cancelled,{code:'DATABASE_ABORTED'});
  controller.abort();
  const next=admission.run(()=>events.push('saved'),{authorize:()=>events.push('check')});
  await Promise.all([next,rejection]);
  assert.deepEqual(events,['check','saved']);
  assert.equal(admission.status().counts.cancelled,1);
 }finally{admission.close();}
});
