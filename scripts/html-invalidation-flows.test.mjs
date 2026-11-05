import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHtmlInvalidation} from '../src/lib/html-invalidation.mjs';
const dir=mkdtempSync(join(tmpdir(),'arena-invalidation-flows-'));process.env.DATA_DIR=dir;
const {db,one,run}=await import('../src/lib/db.mjs');
const {withContentWrite,contentVersion}=await import('../src/lib/content-history.mjs');
const {jobs}=await import('../src/lib/background-jobs.mjs');
const {processWorkerTick}=await import('../src/lib/job-worker.mjs');
const {saveMediaMetadata,rollbackMediaPropagation}=await import('../src/lib/media-metadata.mjs');
const {mediaVersion}=await import('../src/lib/media-history.mjs');
const {writeDatabase}=await import('../src/lib/db-write.mjs');
const store=createHtmlInvalidation(db);
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'writer','Writer',1)");run("INSERT INTO categories VALUES(1,'Test','','test')");
run("INSERT INTO posts(id,title,slug,content,category_id,author_id,created_at,updated_at) VALUES(1,'Title','title','<p>Body</p><img src=\"/media/a.png\">',1,1,1,1)");
run("INSERT INTO media(id,filename,sha256,mime,size,created_at) VALUES(1,'a.png','hash','image/png',1,1)");
async function drain(id){for(let i=0;i<100;i++){const job=jobs.get(id);if(['succeeded','failed'].includes(job.status))return job;await processWorkerTick('invalidation-test',{batchSize:1});}throw new Error('Worker did not finish');}
test('captured-version content conflicts and rejected multi-statement mutations leave generation unchanged',async()=>{
 let before=store.token();const conflict=withContentWrite('post',1,999,'test','save',()=>assert.fail('Conflict must not execute'));assert(conflict.conflict);assert.deepEqual(store.token(),before);
 const failed=withContentWrite('post',1,contentVersion('post',1),'test','save',()=>{run("UPDATE posts SET title='Rollback' WHERE id=1");return {error:'rejected'};});assert(failed.error);assert.deepEqual(store.token(),before);
 const result=await writeDatabase(()=>{run("UPDATE categories SET name='Rollback' WHERE id=1");return {error:'rejected'};});assert(result.error);assert.deepEqual(store.token(),before);
 const saved=withContentWrite('post',1,contentVersion('post',1),'test','save',()=>{run("UPDATE posts SET title='Committed editor' WHERE id=1");return {id:1};});assert(!saved.error);assert(!store.current(before));
});
test('metadata, bounded background propagation and undo invalidate with their durable changes',async()=>{
 const before=store.token();const accepted=saveMediaMetadata({id:1,version:mediaVersion(1),title:'Media',alt:'New alt',caption:'',description:''});assert(accepted.job);assert(!store.current(before));
 const queued=store.token();assert.equal((await drain(accepted.job.id)).status,'succeeded');assert(!store.current(queued));assert.match(one('SELECT content FROM posts WHERE id=1').content,/New alt/);
 const undo=rollbackMediaPropagation({id:1,job_id:accepted.job.id,version:mediaVersion(1)});assert(undo.job,JSON.stringify(undo));const propagated=store.token();assert.equal((await drain(undo.job.id)).status,'succeeded');assert(!store.current(propagated));assert(!one('SELECT content FROM posts WHERE id=1').content.includes('New alt'));
});
test('lost job owner cannot mutate content or invalidate; committed checkpoint and content share the fence',()=>{
 const queued=jobs.enqueue('maintenance','recount'),a=jobs.claim('old');assert.equal(a.id,queued.id);run('UPDATE background_jobs SET lease_until=0 WHERE id=?',a.id);const b=jobs.claim('new');
 const before=store.token();assert.equal(jobs.commit(a,{done:true},()=>run("UPDATE categories SET name='Old worker' WHERE id=1")),false);assert.deepEqual(store.token(),before);
 assert(jobs.commit(b,{done:true},()=>run("UPDATE categories SET name='New worker' WHERE id=1")));assert(!store.current(before));assert.equal(jobs.get(b.id).status,'succeeded');
});
