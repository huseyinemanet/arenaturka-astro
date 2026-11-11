import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as pause} from 'node:timers/promises';
import {DatabaseSync} from 'node:sqlite';
const dir=mkdtempSync(join(tmpdir(),'arena-durable-worker-'));process.env.DATA_DIR=dir;process.env.SERVER_BACKUPS='off';
const {db,run,one}=await import('../src/lib/db.mjs');
const {jobs}=await import('../src/lib/background-jobs.mjs');
const {processWorkerTick,runJobChunk}=await import('../src/lib/job-worker.mjs');
const {mediaVersion}=await import('../src/lib/media-history.mjs');
const {saveMediaMetadata:saveMetadata}=await import('../src/lib/media-metadata.mjs');
const saveMediaMetadata=(input)=>saveMetadata({...input,version:mediaVersion(Number(input.id))});
const {GET}=await import('../src/pages/api/jobs.ts');
const {POST}=await import('../src/pages/api/jobs/[id].ts');
run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'worker','Worker',1)");
run("INSERT INTO categories VALUES(1,'Worker','','worker')");
for(let id=1;id<=120;id++)run("INSERT INTO posts(id,title,slug,content,category_id,author_id,created_at,updated_at,search_text) VALUES(?,?,?, ?,1,1,1,1,'stale')",id,'Haber '+id,'worker-'+id,'<p>İçerik '+id+'</p><img src="/media/a.png">');
run("INSERT INTO media(id,filename,sha256,mime,size,created_at,cloudinary_url) VALUES(1,'a.png','a','image/png',1,1,'https://res.cloudinary.com/dr0lghkx2/image/upload/v1/a.png')");
run("INSERT INTO media(id,filename,sha256,mime,size,created_at,cloudinary_url) VALUES(2,'b.png','b','image/png',1,1,'https://res.cloudinary.com/dr0lghkx2/image/upload/v1/a.png')");
const values={id:1,title:'Title',alt:'Alt',caption:'Caption',description:'Private library note'};
async function drain(id,options={}){for(let i=0;i<500;i++){if(['succeeded','failed'].includes(jobs.get(id).status))return jobs.get(id);await processWorkerTick('unit-worker',{batchSize:5,...options});}throw new Error('Worker did not finish');}
function clear(){db.exec('DELETE FROM background_jobs;DELETE FROM media_metadata_versions;');}
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});

test('Claims exclude other workers, expired leases transfer ownership and stale owners cannot commit',()=>{
 const accepted=jobs.enqueue('maintenance','recount');const a=jobs.claim('a');assert.equal(a.id,accepted.id);assert.equal(jobs.claim('b'),null);
 run('UPDATE background_jobs SET lease_until=0 WHERE id=?',a.id);const b=jobs.claim('b');assert.equal(b.id,a.id);
 assert.equal(jobs.commit(a,{done:true},()=>assert.fail('Stale owner wrote data')),false);
 assert(jobs.commit(b,{done:true}));clear();
});
test('Expired jobs stop retrying after bounded crash recovery attempts',()=>{
 const accepted=jobs.enqueue('maintenance','recount');
 for(let i=0;i<5;i++){assert(jobs.claim('crash-'+i));run('UPDATE background_jobs SET lease_until=0 WHERE id=?',accepted.id);}
 assert.equal(jobs.claim('sixth'),null);assert.equal(jobs.get(accepted.id).status,'failed');assert.equal(jobs.get(accepted.id).error_code,'worker-interrupted');assert(jobs.retry(accepted.id));assert.equal((jobs.claim('recovered')).attempts,1);clear();
});
test('Queue and media metadata commit atomically, including capacity rejection',()=>{
 for(let i=0;i<100;i++)jobs.enqueue('maintenance','recount');
 const before=one('SELECT * FROM media WHERE id=1');const result=saveMediaMetadata({...values,alt:'Must not save'});assert.equal(result.status,503);assert.deepEqual(one('SELECT * FROM media WHERE id=1'),before);clear();
});
test('Newer metadata supersedes old work and overlapping aliases converge on the newest values',async()=>{
 const older=saveMediaMetadata({...values,alt:'Older'});const newer=saveMediaMetadata({...values,alt:'Newest'});
 assert.equal((await drain(older.job.id)).status,'succeeded');assert.equal(JSON.parse(jobs.get(older.job.id).result).superseded,true);
 await drain(newer.job.id);assert.equal(one('SELECT alt FROM media WHERE id=2').alt,'Newest');assert.match(one('SELECT content FROM posts WHERE id=120').content,/Newest/);
 const aliasFirst=saveMediaMetadata({...values,alt:'A'});const aliasLast=saveMediaMetadata({...values,id:2,alt:'B'});
 await drain(aliasFirst.job.id);await drain(aliasLast.job.id);assert.equal(one('SELECT alt FROM media WHERE id=1').alt,'B');assert.match(one('SELECT content FROM posts WHERE id=1').content,/alt="B"/);clear();
});
test('Concurrent editor changes survive compare-and-swap and are included on the next chunk',async()=>{
 const accepted=saveMediaMetadata({...values,alt:'Concurrent alt'});let changed=false;
 const writer=new DatabaseSync(join(dir,'arena.sqlite'));
 try{
  await drain(accepted.job.id,{beforeWrite:job=>{if(!changed&&job.checkpoint.stage==='posts'){changed=true;writer.prepare("UPDATE posts SET title='Editor title',content='<p>Editor text</p><img src=\"/media/a.png\">',updated_at=999 WHERE id=1").run();}}});
  const row=one('SELECT * FROM posts WHERE id=1');assert.equal(row.title,'Editor title');assert.match(row.content,/Editor text/);assert.match(row.content,/Concurrent alt/);assert.equal(row.updated_at,999);assert.equal(jobs.get(accepted.job.id).processed,120);
 }finally{writer.close();}clear();
});
test('Status projections redact payload/checkpoints and retries require administrator CSRF',async()=>{
 const accepted=saveMediaMetadata(values);const claimed=jobs.claim('unit-worker');jobs.fail(claimed);
 const response=await GET({locals:{admin:{}},url:new URL('https://arenaturka.com/api/jobs?kind=media&resource=1')});const result=await response.json();assert.equal(response.headers.get('Cache-Control'),'private, no-store');assert(!JSON.stringify(result).includes('Private library note'));assert.equal(result.jobs[0].payload,undefined);assert.equal(result.jobs[0].owner,undefined);
 assert.equal((await GET({locals:{},url:new URL('https://arenaturka.com/api/jobs?kind=media')})).status,403);
 const retry=async(csrf,admin=true)=>{const body=new FormData();body.set('csrf',csrf);return POST({params:{id:String(accepted.job.id)},locals:{admin:admin?{csrf:'valid'}:null},request:new Request('https://arenaturka.com/api/jobs/'+accepted.job.id,{method:'POST',body}),redirect:(location,status)=>new Response(null,{status,headers:{location}})});};
 assert.equal((await retry('bad')).status,403);assert.equal((await retry('valid',false)).status,403);assert.equal((await retry('valid')).status,303);assert.equal(jobs.get(accepted.job.id).status,'queued');clear();
});
test('Real worker process resumes a killed job, records heartbeats and leaves parent timers responsive',async()=>{
 const accepted=jobs.enqueue('maintenance','rebuild-search');let child;
 const start=()=>spawn(process.execPath,['scripts/background-worker.mjs'],{cwd:process.cwd(),env:{...process.env,DATA_DIR:dir,SERVER_BACKUPS:'off'},stdio:['ignore','ignore','pipe']});
 const waitFor=async condition=>{for(let i=0;i<300;i++){if(condition())return;await pause(20);}throw new Error('Worker timeout');};
 try{
  child=start();await waitFor(()=>jobs.get(accepted.id).processed>0&&jobs.get(accepted.id).status==='running');
  assert(jobs.health().healthy);assert.notEqual(jobs.health().pid,process.pid);
  const before=jobs.get(accepted.id).processed;const exited=once(child,'exit');child.kill('SIGKILL');await exited;
  const checkpoint=jobs.get(accepted.id).processed;assert(checkpoint>=before&&checkpoint<120);
  run('UPDATE background_jobs SET lease_until=0 WHERE id=?',accepted.id);
  child=start();let timerFired=false;setTimeout(()=>{timerFired=true;},0);await pause(10);assert(timerFired);
  await waitFor(()=>jobs.get(accepted.id).status==='succeeded');assert.equal(jobs.get(accepted.id).processed,120);assert(!one("SELECT id FROM posts WHERE search_text='stale'"));
 }finally{if(child&&child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill('SIGTERM');await exited;}}
 clear();
});

test('Optimization reports unsupported mode honestly without changing content',async()=>{
 const before=one('SELECT content FROM posts WHERE id=1').content;
 const accepted=jobs.enqueue('maintenance','optimize');await drain(accepted.id);
 const result=jobs.view(jobs.get(accepted.id)).result;
 assert.equal(result.incrementalVacuum,false);assert.equal(result.reclaimedBytes,0);
 assert(result.before.bytes>0);assert(result.after.bytes>0);assert.match(result.details.join(' '),/Önceki.*Sonraki.*Geri kazanılan/s);
 assert.equal(one('SELECT content FROM posts WHERE id=1').content,before);clear();
});
test('Incremental optimization reclaims pages and atomically rolls back a failed checkpoint',async()=>{
 // This is exclusively the disposable test database, never runtime startup.
 db.exec('PRAGMA auto_vacuum=INCREMENTAL; VACUUM; CREATE TABLE optimization_fixture(id INTEGER PRIMARY KEY, payload BLOB)');
 for(let i=0;i<250;i++)run('INSERT INTO optimization_fixture VALUES(?,zeroblob(8192))',i);
 run('DELETE FROM optimization_fixture WHERE id<240');
 const free=one('PRAGMA freelist_count').freelist_count;assert(free>64);
 const accepted=jobs.enqueue('maintenance','optimize');
 await processWorkerTick('unit-worker');await processWorkerTick('unit-worker');
 const job=jobs.claim('unit-worker'),pages=one('PRAGMA page_count').page_count;
 db.exec("CREATE TEMP TRIGGER reject_checkpoint BEFORE UPDATE OF checkpoint ON background_jobs BEGIN SELECT RAISE(ABORT,'test rollback'); END");
 await assert.rejects(runJobChunk(job),/test rollback/);
 assert.equal(one('PRAGMA page_count').page_count,pages);
 db.exec('DROP TRIGGER reject_checkpoint');
 await drain(accepted.id);
 const result=jobs.view(jobs.get(accepted.id)).result;
 assert(result.incrementalVacuum);assert(result.reclaimedBytes>0);assert(result.reclaimedBytes<=512*4096);
 assert.equal(one('SELECT COUNT(*) n FROM optimization_fixture').n,10);
 assert.equal(one('SELECT length(payload) n FROM optimization_fixture LIMIT 1').n,8192);
 assert.equal(one('PRAGMA integrity_check').integrity_check,'ok');
 db.exec('DROP TABLE optimization_fixture');clear();
});
