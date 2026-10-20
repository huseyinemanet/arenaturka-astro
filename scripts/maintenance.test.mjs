import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,existsSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
const dir=mkdtempSync(join(tmpdir(),'arena-maintenance-'));process.env.DATA_DIR=dir;
const {db}=await import('../src/lib/db.mjs');
const {maintenance}=await import('../src/lib/maintenance-service.mjs');
const {createMaintenance}=await import('../src/lib/maintenance.mjs');
const {originalMedia}=await import('../src/lib/media-cache.mjs');
const {POST}=await import('../src/pages/api/maintenance.ts');
const now=Math.floor(Date.now()/1000);
db.exec("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'one','Bir',1); INSERT INTO categories(id,name,slug) VALUES(1,'Test','test'); INSERT INTO posts(id,title,slug,content,category_id,author_id,created_at,updated_at,search_text) VALUES(1,'İstanbul Haberi','test','<p>İçerik</p>',1,1,1,1,'stale'); INSERT INTO admins(id,username,password_hash) VALUES(1,'admin','hash');");
const count=table=>db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n;
const post=(fields,admin={csrf:'valid'})=>{const body=new FormData();for(const [k,v]of Object.entries(fields))body.set(k,v);return POST({request:new Request('https://arenaturka.com/api/maintenance',{method:'POST',body}),locals:{admin},redirect:(location,status)=>new Response(null,{status,headers:{location}})});};
test('maintenance rejects unauthorized, bad CSRF, unknown actions and unconfirmed cleanup',async()=>{
 assert.equal((await post({operation:'optimize',csrf:'valid'},null)).status,403);
 assert.equal((await post({operation:'optimize',csrf:'bad'})).status,403);
 assert.equal((await post({operation:'DROP TABLE posts',csrf:'valid'})).status,400);
 assert.equal((await post({operation:'cleanup',csrf:'valid'})).status,400);assert.equal(maintenance.last(),null);
});
test('maintenance checks integrity, reports foreign-key violations without deleting them and counts live records',async()=>{
 assert.equal((await maintenance.execute('check')).ok,true);assert((await maintenance.execute('recount')).details.includes('Haberler: 1'));
 db.exec("UPDATE posts SET status='draft'");assert.equal(maintenance.counts().Haberler,0);db.exec("UPDATE posts SET status='published'");
 db.exec("PRAGMA foreign_keys=OFF; INSERT INTO comments(id,post_id,author_id,author_name,content,created_at) VALUES(99,999,1,'Bir','orphan',1); PRAGMA foreign_keys=ON;");
 const broken=await maintenance.execute('check');assert.equal(broken.ok,false);assert(broken.details.includes('İlişki ihlali: 1'));assert.equal(count('comments'),1);db.exec('DELETE FROM comments WHERE id=99');
});
test('maintenance rebuilds search with recoverable backup and optimization preserves content',async()=>{
 const result=await maintenance.execute('rebuild-search');assert.equal(result.ok,true);assert.equal(db.prepare('SELECT search_text FROM posts').get().search_text,'istanbul haberi icerik');
 const saved=new DatabaseSync(join(dir,'maintenance-backups',result.snapshot));assert.equal(saved.prepare('SELECT search_text FROM posts').get().search_text,'stale');saved.close();
 assert.equal((await maintenance.execute('optimize')).ok,true);assert.equal(count('posts'),1);assert.equal(count('members'),1);
});
test('maintenance cleanup preserves active sessions, content and recent errors',async()=>{
 for(const [key,time]of [['old',now-1],['active',now+86400]]){
 db.prepare('INSERT INTO sessions VALUES(?,1,?,?)').run(key,key,time);db.prepare('INSERT INTO member_sessions VALUES(?,1,?,?)').run(key,key,time);db.prepare('INSERT INTO oauth_states VALUES(?,?,?,?,?,?)').run(key,key,key,key,'/',time);
 }
 for(const [key,time]of [['old',now-2*86400],['active',now]]){
 db.prepare('INSERT INTO login_attempts VALUES(?,1,?)').run(key,time);db.prepare('INSERT INTO comment_limits VALUES(?,?,?,1)').run(key,time,time);
 db.prepare('INSERT INTO error_logs(created_at,status,method,url,actor,ip,message,request_id) VALUES(?,404,\'GET\',\'/\',\'Test\',\'\',\'Test\',?)').run(key==='old'?now-31*86400:time,key);
 }
 db.prepare('INSERT INTO member_sessions VALUES(?,1,?,0)').run('persistent','csrf');
 const result=await maintenance.execute('cleanup',{confirmed:true});assert.equal(result.ok,true);assert(existsSync(join(dir,'maintenance-backups',result.snapshot)));
 for(const table of ['sessions','member_sessions','oauth_states','login_attempts','comment_limits','error_logs'])assert.equal(count(table),table==='member_sessions'?2:1,table);
 assert.equal(count('posts'),1);assert.equal(count('members'),1);assert.equal(count('categories'),1);assert.equal(db.prepare('SELECT token_hash FROM sessions').get().token_hash,'active');
});
test('maintenance clears allowed caches and API redirects after POST',async()=>{
 writeFileSync(join(dir,'software-versions.json'),'{}');writeFileSync(join(dir,'keep.json'),'{}');originalMedia.set('test','stale');
 const response=await post({operation:'clear-cache',csrf:'valid'});assert.equal(response.status,303);assert.equal(response.headers.get('location'),'/admin/bakim#son-islem');assert.equal(originalMedia.size,0);assert.equal(existsSync(join(dir,'software-versions.json')),false);assert(existsSync(join(dir,'keep.json')));assert.equal(maintenance.last().id,'clear-cache');
});
test('maintenance backup failure blocks changes and rejects concurrent operations',async()=>{
 const blocked=join(dir,'not-a-directory');writeFileSync(blocked,'x');const service=createMaintenance({db,dataDir:blocked,clearCache:async()=>{}});await assert.rejects(service.execute('cleanup',{confirmed:true}));assert.equal(count('sessions'),1);
 let release;const busy=createMaintenance({db,dataDir:dir,clearCache:()=>new Promise(resolve=>release=resolve)});const pending=busy.execute('clear-cache');assert.equal((await busy.execute('check')).status,409);release();await pending;
});
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
