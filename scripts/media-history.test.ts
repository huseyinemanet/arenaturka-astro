import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-media-history-'));process.env.DATA_DIR=dir;process.env.SERVER_BACKUPS='off';
const {db,run,one,all}=await import('../src/lib/db.mjs');
const {mediaVersion,mediaCounter,mediaHistory}=await import('../src/lib/media-history.mjs');
const {saveMediaMetadata,rollbackMediaPropagation}=await import('../src/lib/media-metadata.mjs');
const {jobs}=await import('../src/lib/background-jobs.mjs');
const {processWorkerTick}=await import('../src/lib/job-worker.mjs');
const {POST}=await import('../src/pages/api/manage.ts');
run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'review','Review',1)");run("INSERT INTO categories VALUES(1,'Review','','review')");
const original='<p>Keep <b>all</b> bytes.</p><figure><img src="/media/a.png" alt="Old"><figcaption>Old caption</figcaption></figure>';
function reset(){
 db.exec('DELETE FROM posts;DELETE FROM media;DELETE FROM background_jobs;DELETE FROM media_job_changes;');
 run("INSERT INTO media(id,filename,original_url,sha256,mime,size,created_at,alt,caption) VALUES(1,'a.png','https://example.test/a','a','image/png',1,1,'Old','Old caption')");
 run("INSERT INTO media(id,filename,original_url,sha256,mime,size,created_at,alt,caption) VALUES(2,'alias.png','https://example.test/a','b','image/png',1,1,'Alias old','Alias caption')");
 for(let id=1;id<=25;id++)run("INSERT INTO posts(id,title,slug,content,status,category_id,author_id,created_at,updated_at,search_text) VALUES(?,?,?,?,'published',1,1,1,1,'old')",id,'Post '+id,'post-'+id,original);
}
const values=(id=1)=>({id,title:'',alt:'New',caption:'New caption',description:'Private',version:mediaVersion(id)});
async function drain(id:number){for(let i=0;i<200;i++){const job=jobs.get(id);if(['succeeded','failed'].includes(job.status)){assert.equal(job.status,'succeeded');return JSON.parse(job.result);}await processWorkerTick('history-test',{batchSize:3});}throw new Error('worker timeout');}
const send=(fields:Record<string,unknown>,csrf='valid')=>{const form=new FormData();for(const [k,v]of Object.entries({csrf,action:'save-media',...fields}))form.set(k,String(v));return POST({request:new Request('https://arenaturka.com/api/manage',{method:'POST',body:form,headers:{Accept:'application/json'}}),locals:{admin:{admin_id:1,username:'Review admin',token_hash:'fixture',expires_at:4102444800,csrf:'valid'}},redirect:(url,status)=>new Response(null,{status,headers:{Location:url}})});};
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
test('HTTP rejects stale, missing and alias editor versions without saving or enqueueing; history restore requires CSRF and confirmation',async()=>{
 reset();const stale=values(),alias=values(2),before=mediaCounter(1);
 const accepted=await send(stale);assert.equal(accepted.status,202);const acceptedJob=(await accepted.json()).job;
 const count=one('SELECT COUNT(*) n FROM background_jobs').n;
 for(const payload of [{...stale,alt:'Lost'}, {...values(),version:''}, {...alias,caption:'Stale alias'}]){const response=await send(payload);assert.equal(response.status,409);assert.equal((await response.json()).conflict,true);}
 assert.equal(one('SELECT COUNT(*) n FROM background_jobs').n,count);assert.equal(one('SELECT alt FROM media WHERE id=1').alt,'New');assert.equal(mediaCounter(1),before+1);
 await drain(acceptedJob.id);
 const restore={action:'restore-media-revision',id:1,version:mediaVersion(1),target_version:before,confirm:'yes'};
 assert.equal((await send(restore,'wrong')).status,403);assert.equal((await send({...restore,confirm:''})).status,400);
 const restored=await send(restore);assert.equal(restored.status,202);await drain((await restored.json()).job.id);
 assert.equal(one('SELECT alt FROM media WHERE id=1').alt,'Old');assert.equal(mediaHistory(1)[0].operation,'restore');assert.equal((await send(restore)).status,409);
});
test('Undo restores exact article markup in bounded durable batches and preserves publication metadata and later edits',async()=>{
 reset();const saved=saveMediaMetadata(values());await drain(saved.job.id);
 run("UPDATE posts SET title='Later title',content='<p>Later edit</p>' WHERE id=2");
 const undo=rollbackMediaPropagation({id:1,job_id:saved.job.id,version:mediaVersion(1)});assert.equal(undo.saved,true);
 const result=await drain(undo.job.id);assert.equal(result.restoredPosts,24);assert.equal(result.skippedPosts,1);
 assert.equal(one('SELECT content FROM posts WHERE id=1').content,original);assert.equal(one('SELECT content FROM posts WHERE id=2').content,'<p>Later edit</p>');
 assert.equal(one('SELECT alt FROM media WHERE id=1').alt,'Old');assert.equal(one('SELECT alt FROM media WHERE id=2').alt,'Alias old');
 assert.deepEqual(JSON.parse(JSON.stringify(one('SELECT status,created_at,updated_at FROM posts WHERE id=1'))),{status:'published',created_at:1,updated_at:1});
 assert.equal(rollbackMediaPropagation({id:1,job_id:saved.job.id,version:mediaVersion(1)}).status,409);
});
test('Partial propagation can be undone; crash rollback is atomic and retry does not apply a receipt twice',async()=>{
 reset();const saved=saveMediaMetadata(values());
 for(let i=0;i<100;i++){await processWorkerTick('history-test',{batchSize:3});if(Number(one("SELECT COUNT(*) n FROM media_job_changes WHERE kind='post'").n)>0)break;}
 const changed=Number(one("SELECT COUNT(*) n FROM media_job_changes WHERE kind='post'").n);assert(changed>0&&changed<25);
 const undo=rollbackMediaPropagation({id:1,job_id:saved.job.id,version:mediaVersion(1)});
 await processWorkerTick('history-test',{batchSize:3}); // supersede in-flight source
 let injected=false;
 for(let i=0;i<100;i++){
  if(jobs.get(undo.job.id).status==='failed')break;
  await processWorkerTick('history-test',{batchSize:3,beforeWrite(job){if(!injected&&job.id===undo.job.id){injected=true;throw new Error('injected');}}});
 }
 assert(injected);assert.equal(jobs.get(undo.job.id).status,'failed');assert(jobs.retry(undo.job.id));
 const result=await drain(undo.job.id);assert.equal(result.restoredPosts,changed);assert.equal(Number(one('SELECT COUNT(*) n FROM posts WHERE content=?',original).n),25);
});
test('Undo never overwrites edits between parsing and commit, newer media operations, or reused post IDs',async()=>{
 reset();const first=saveMediaMetadata(values());await drain(first.job.id);
 const oldToken=mediaVersion(1);const next=saveMediaMetadata({...values(),alt:'Newest'});assert.equal(rollbackMediaPropagation({id:1,job_id:first.job.id,version:oldToken}).status,409);await drain(next.job.id);
 const undo=rollbackMediaPropagation({id:1,job_id:next.job.id,version:mediaVersion(1)});
 run('DELETE FROM posts WHERE id=3');run("INSERT INTO posts(id,title,slug,content,category_id,author_id,created_at,updated_at,search_text) VALUES(3,'Reused','reused','<p>New entity</p>',1,1,1,1,'')");
 let edited=false;
 for(let i=0;i<200;i++){
  if(jobs.get(undo.job.id).status==='succeeded')break;
  await processWorkerTick('history-test',{batchSize:3,beforeWrite(job){if(!edited&&job.id===undo.job.id&&job.checkpoint.kind==='post'){edited=true;run("UPDATE posts SET content='<p>Concurrent change</p>' WHERE id=1");}}});
 }
 assert(edited);assert.equal(one('SELECT content FROM posts WHERE id=1').content,'<p>Concurrent change</p>');assert.equal(one('SELECT content FROM posts WHERE id=3').content,'<p>New entity</p>');
});
test('An error inside an undo batch rolls back restored HTML and receipt outcomes together',async()=>{
 reset();const saved=saveMediaMetadata(values());await drain(saved.job.id);
 const undo=rollbackMediaPropagation({id:1,job_id:saved.job.id,version:mediaVersion(1)});
 db.exec("CREATE TRIGGER fail_undo_batch BEFORE UPDATE OF content ON posts WHEN OLD.id=2 BEGIN SELECT RAISE(ABORT,'injected undo failure'); END;");
 for(let i=0;i<100&&jobs.get(undo.job.id).status!=='failed';i++)await processWorkerTick('history-test',{batchSize:3});
 assert.equal(jobs.get(undo.job.id).status,'failed');assert.match(String(one('SELECT content FROM posts WHERE id=1').content),/alt="New"/);
 assert.equal(one("SELECT outcome FROM media_job_changes WHERE job_id=? AND kind='post' AND entity_id=1",saved.job.id).outcome,'');
 db.exec('DROP TRIGGER fail_undo_batch');assert(jobs.retry(undo.job.id));const result=await drain(undo.job.id);assert.equal(result.restoredPosts,25);
});
test('Legacy writes advance media counters, bounded history retains empty fields, and deletion prevents ID reuse ABA',()=>{
 reset();const token=mediaVersion(1);for(let i=0;i<60;i++)run('UPDATE media SET alt=? WHERE id=1','Legacy '+i);
 assert.equal(mediaHistory(1).length,50);assert.notEqual(mediaVersion(1),token);
 run("UPDATE media SET alt='',caption='',description='' WHERE id=1");assert.equal(mediaHistory(1)[0].snapshot.alt,'');
 const stale=values(),oldCounter=mediaCounter(1);run('DELETE FROM media WHERE id=1');run("INSERT INTO media(id,filename,sha256,mime,size,created_at) VALUES(1,'new.png','new','image/png',1,1)");
 assert(mediaCounter(1)>oldCounter);assert.equal(saveMediaMetadata(stale).status,409);
 assert.equal(all('SELECT * FROM media_write_context').length,0);
});
