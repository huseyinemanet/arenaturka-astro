import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,existsSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-maintenance-'));process.env.DATA_DIR=dir;process.env.SERVER_BACKUPS='off';
const {db}=await import('../src/lib/db.mjs');
const {maintenance}=await import('../src/lib/maintenance-service.mjs');
const {jobs}=await import('../src/lib/background-jobs.mjs');
const {processWorkerTick}=await import('../src/lib/job-worker.mjs');
const {POST}=await import('../src/pages/api/maintenance.ts');
const now=Math.floor(Date.now()/1000);
db.exec("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'one','Bir',1); INSERT INTO categories(id,name,slug) VALUES(1,'Test','test'); INSERT INTO posts(id,title,slug,content,category_id,author_id,created_at,updated_at,search_text) VALUES(1,'İstanbul Haberi','test','<p>İçerik</p>',1,1,1,1,'stale'); INSERT INTO admins(id,username,password_hash) VALUES(1,'admin','hash');");
const count=table=>db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n;
const post=(fields,admin={csrf:'valid'},json=false)=>{const body=new FormData();for(const [k,v]of Object.entries(fields))body.set(k,v);return POST({request:new Request('https://arenaturka.com/api/maintenance',{method:'POST',body,headers:json?{Accept:'application/json'}:{}}),locals:{admin},redirect:(location,status)=>new Response(null,{status,headers:{location}})});};
const drain=async id=>{for(let step=0;step<200;step++){const row=jobs.get(id);if(['succeeded','failed'].includes(row.status))return row;await processWorkerTick('maintenance-test',{batchSize:2});}throw new Error('Job did not finish');};
const execute=async(operation,options={})=>{const accepted=await maintenance.execute(operation,options);assert.equal(accepted.status,202);const result=await drain(accepted.job.id);assert.equal(result.status,'succeeded');return JSON.parse(result.result);};
test('Maintenance accepts only authenticated validated requests and returns a queued job immediately',async()=>{
 assert.equal((await post({operation:'optimize',csrf:'valid'},null)).status,403);
 assert.equal((await post({operation:'optimize',csrf:'bad'})).status,403);
 assert.equal((await post({operation:'DROP TABLE posts',csrf:'valid'})).status,400);
 assert.equal((await post({operation:'cleanup',csrf:'valid'})).status,400);assert.equal(maintenance.last(),null);
 const response=await post({operation:'rebuild-search',csrf:'valid'},undefined,true);assert.equal(response.status,202);
 const result=await response.json();assert.equal(result.job.status,'queued');assert.equal(db.prepare('SELECT search_text FROM posts').get().search_text,'stale');
 await drain(result.job.id);assert.equal(db.prepare('SELECT search_text FROM posts').get().search_text,'istanbul haberi icerik');
});
test('Worker checks integrity and foreign keys per table, and preserves invalid records for inspection',async()=>{
 assert.equal((await execute('check')).ok,true);assert((await execute('recount')).details.includes('Haberler: 1'));
 db.exec("PRAGMA foreign_keys=OFF; INSERT INTO comments(id,post_id,author_id,author_name,content,created_at) VALUES(99,999,1,'Bir','orphan',1); PRAGMA foreign_keys=ON;");
 const broken=await execute('check');assert.equal(broken.ok,false);assert.equal(broken.violations,1);assert.equal(count('comments'),1);db.exec('DELETE FROM comments WHERE id=99');
});
test('Online optimization is bounded and preserves content without creating server snapshots',async()=>{
 const result=await execute('optimize');assert.equal(typeof result.incrementalVacuum,'boolean');assert.equal(count('posts'),1);assert.equal(count('members'),1);assert.equal(existsSync(join(dir,'maintenance-backups')),false);
});
test('Chunked cleanup preserves active and persistent sessions, content and recent errors',async()=>{
 for(const [key,time]of [['old',now-1],['active',now+86400]]){
 db.prepare('INSERT INTO sessions VALUES(?,1,?,?)').run(key,key,time);db.prepare('INSERT INTO member_sessions VALUES(?,1,?,?)').run(key,key,time);db.prepare('INSERT INTO oauth_states VALUES(?,?,?,?,?,?)').run(key,key,key,key,'/',time);
 }
 for(const [key,time]of [['old',now-2*86400],['active',now]]){
 db.prepare('INSERT INTO login_attempts VALUES(?,1,?)').run(key,time);db.prepare('INSERT INTO comment_limits VALUES(?,?,?,1)').run(key,time,time);
 db.prepare('INSERT INTO error_logs(created_at,status,method,url,actor,ip,message,request_id) VALUES(?,404,\'GET\',\'/\',\'Test\',\'\',\'Test\',?)').run(key==='old'?now-31*86400:time,key);
 }
 db.prepare('INSERT INTO member_sessions VALUES(?,1,?,0)').run('persistent','csrf');
 const result=await execute('cleanup',{confirmed:true});assert.equal(result.deleted,6);
 for(const table of ['sessions','member_sessions','oauth_states','login_attempts','comment_limits','error_logs'])assert.equal(count(table),table==='member_sessions'?2:1,table);
 assert.equal(count('posts'),1);assert.equal(count('members'),1);assert.equal(existsSync(join(dir,'maintenance-backups')),false);
});
test('Cache invalidation records a cross-process generation and removes only the allowed cache file',async()=>{
 writeFileSync(join(dir,'software-versions.json'),'{}');writeFileSync(join(dir,'keep.json'),'{}');
 const response=await post({operation:'clear-cache',csrf:'valid'});assert.equal(response.status,303);assert.equal(response.headers.get('location'),'/admin/bakim#son-islem');
 const job=jobs.list('maintenance')[0];assert.equal(existsSync(join(dir,'software-versions.json')),true);await drain(job.id);
 assert.equal(existsSync(join(dir,'software-versions.json')),false);assert(existsSync(join(dir,'keep.json')));assert.equal(maintenance.last().id,'clear-cache');assert.equal(db.prepare("SELECT value FROM settings WHERE key='background_cache_generation'").get().value,String(job.id));
});
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
