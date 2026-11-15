import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-errors-'));process.env.DATA_DIR=dir;
const {recordError,listErrors,deleteErrors,safeRequestUrl,safeErrorText,flushErrorLogs,withErrorLogging,errorLogStatus}=await import('../src/lib/error-log.mjs');
const {db,run,one}=await import('../src/lib/db.mjs');
const request=new Request('https://example.com/test?token=private&email=hidden');
test('error lifecycle: safe context, filters, pagination, bounded deletion and retention',async()=>{
 assert.equal(safeRequestUrl(request.url),'/test?[gizlendi]');
 assert.equal(safeErrorText('token=secret password:abc https://example.com/x?code=private'),'token=[gizlendi] password=[gizlendi] /x?[gizlendi]');
 recordError({request,admin:{username:'test-admin'},message:'Test failure',status:403,ip:'127.0.0.1'});
 await flushErrorLogs();let result=listErrors();assert.equal(result.total,1);assert.equal(result.rows[0].actor,'Yönetici: test-admin');assert.ok(!JSON.stringify(result).includes('private'));
 assert.equal(listErrors({q:'127.0.0.1',status:403}).total,1);assert.equal(listErrors({status:500}).total,0);
 recordError({request,message:'Hidden not found',status:404});
 await flushErrorLogs();const hidden=one('SELECT id FROM error_logs WHERE status=404').id;
 assert.equal(listErrors().total,1);
 assert.equal(listErrors({status:404}).total,0);
 assert.equal(listErrors({q:'Hidden'}).total,0);
 assert.equal(listErrors({limit:5000}).rows.some(row=>row.status===404),false);
 assert.equal(deleteErrors([hidden]),0);
 const boundary=hidden;
 recordError({request,message:'New error',status:500});
 await flushErrorLogs();assert.equal(deleteErrors([],boundary),1);assert.equal(listErrors().total,1);
 assert.equal(one('SELECT COUNT(*) n FROM error_logs WHERE status=404').n,1);
 run('DELETE FROM error_logs WHERE status=404');
 assert.equal(deleteErrors(['NaN','-1','1 OR 1=1']),0);
 assert.equal(deleteErrors([listErrors().rows[0].id]),1);
 for(let i=0;i<25;i++)recordError({request,message:'Page '+i});
 await flushErrorLogs();result=listErrors({page:999});assert.equal(result.page,2);assert.equal(result.rows.length,5);
 assert.equal(listErrors({page:1.5}).page,1);
 assert.equal(listErrors({q:'Page',limit:5000}).rows.length,25);
 run('UPDATE error_logs SET created_at=? WHERE id=(SELECT MIN(id) FROM error_logs)',1);
 recordError({request,message:'Retention'});await flushErrorLogs();assert.equal(one('SELECT COUNT(*) n FROM error_logs WHERE created_at=1').n,0);
 const insert=db.prepare('INSERT INTO error_logs(created_at,status,method,url,actor,ip,message,request_id) VALUES(?,500,\'GET\',\'/\',\'Ziyaretçi\',\'\',\'test\',\'test\')');
 db.exec('BEGIN');for(let i=0;i<5010;i++)insert.run(Math.floor(Date.now()/1000));db.exec('COMMIT');
 recordError({request,message:'Bounded'});await flushErrorLogs();assert.equal(listErrors().total,5000);
});
test('Missing-page and rate-limited traffic do not compete with actionable error diagnostics',async()=>{
 const before=errorLogStatus(),context={request,locals:{}};
 for(let i=0;i<50;i++){
  const response=await withErrorLogging(context,async()=>new Response('limited',{status:429}));
  assert.equal(response.status,429);assert(response.headers.get('X-Request-ID'));
 }
 assert.equal(errorLogStatus().ignoredRateLimited-before.ignoredRateLimited,50);
 assert.deepEqual(errorLogStatus().counts,before.counts);
 for(let i=0;i<200;i++){
  const response=await withErrorLogging(context,async()=>new Response('missing',{status:404}));
  assert.equal(response.status,404);assert(response.headers.get('X-Request-ID'));
 }
 const after=errorLogStatus();
 assert.equal(after.ignoredNotFound-before.ignoredNotFound,200);
 assert.deepEqual(after.counts,before.counts);
 for(const status of [401,403,500]){
  const response=await withErrorLogging(context,async()=>new Response('failure',{status}));
  await flushErrorLogs();
  assert.equal(one('SELECT status FROM error_logs WHERE request_id=?',response.headers.get('X-Request-ID')).status,status);
 }
});
test('Failed diagnostics expose a bounded reason without SQL, message or secrets',async()=>{
 db.exec("CREATE TEMP TRIGGER reject_error BEFORE INSERT ON error_logs BEGIN SELECT RAISE(ABORT,'private-secret'); END");
 const before=errorLogStatus().counts.failed;
 try{
  recordError({request,message:'password=private-secret'});await flushErrorLogs();
  const status=errorLogStatus();
  assert.equal(status.counts.failed,before+1);
  assert.equal(status.lastFailure.reason,'write');assert.equal(status.lastFailure.sqliteCode,19);
  assert(status.lastFailure.at>0);assert(!JSON.stringify(status).includes('private-secret'));
 }finally{db.exec('DROP TRIGGER reject_error');}
 recordError({request,message:'recovered diagnostic'});await flushErrorLogs();
 assert(one("SELECT id FROM error_logs WHERE message='recovered diagnostic'"));
});
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
