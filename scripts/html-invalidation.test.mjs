import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {migrate,verifyMigrations} from '../src/lib/schema-migrations.mjs';
import {createHtmlInvalidation} from '../src/lib/html-invalidation.mjs';
async function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'arena-invalidation-')),path=join(dir,'arena.sqlite'),db=new DatabaseSync(path);
 db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=0');await migrate(db);
 db.exec("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'writer','Public writer',1); INSERT INTO categories VALUES(1,'Test','','test'); INSERT INTO posts(id,title,slug,content,category_id,author_id,created_at,updated_at) VALUES(1,'Initial','initial','<p>Body</p>',1,1,1,1)");
 t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
 return {dir,path,db,store:createHtmlInvalidation(db)};
}
const req=()=>new Request('https://arenaturka.com/initial');
const html=()=>new Response('Public',{headers:{'Content-Type':'text/html'}});
test('mutation and generation commit atomically; rollback, savepoint and rejected SQL do not persist',async t=>{
 const {db,store}=await fixture(t);const before=store.token();
 db.exec("BEGIN IMMEDIATE; UPDATE posts SET title='Not committed' WHERE id=1");assert.throws(()=>store.token(),/autocommit/);db.exec('ROLLBACK');assert.deepEqual(store.token(),before);
 db.exec("BEGIN; SAVEPOINT item; UPDATE categories SET name='Undo' WHERE id=1; ROLLBACK TO item; RELEASE item; COMMIT");assert.deepEqual(store.token(),before);
 assert.throws(()=>db.exec("UPDATE posts SET category_id=999 WHERE id=1"),/FOREIGN KEY/);assert.deepEqual(store.token(),before);
 db.exec('UPDATE categories SET name=name WHERE id=1');assert.deepEqual(store.token(),before);
 db.exec("UPDATE posts SET title='Committed' WHERE id=1");assert(store.token().generation>before.generation);assert.equal(store.current(before),false);
});
test('old renders and late fills remain fenced after update, slug redirect, unpublish and delete',async t=>{
 const {db,store}=await fixture(t);const start=store.begin(req());assert(start);assert(store.canStore(req(),html(),start,{publicRouteVerified:true}));
 db.exec("BEGIN; INSERT INTO post_slug_history VALUES('initial',1,1); UPDATE posts SET slug='changed' WHERE id=1; COMMIT");
 assert.equal(store.canStore(req(),html(),start,{publicRouteVerified:true}),false);assert.equal(db.prepare("SELECT p.slug FROM post_slug_history h JOIN posts p ON p.id=h.post_id WHERE h.slug='initial'").get().slug,'changed');
 // Generation-keyed entries can be inserted late, but may never pass a HIT fence.
 const late={generation:start,body:'old html'};assert(!store.current(late.generation));
 const published=store.token();db.exec("UPDATE posts SET status='draft' WHERE id=1");assert(!store.current(published));
 const draft=store.token();db.exec('BEGIN; DELETE FROM post_slug_history; DELETE FROM posts WHERE id=1; COMMIT');assert(!store.current(draft));assert(!store.current(start));
 db.exec("INSERT INTO posts(id,title,slug,content,category_id,author_id,created_at,updated_at) VALUES(1,'Reused id','initial','new',1,1,1,1)");assert(!store.current(start));
});
test('coalesced durable outbox is bounded, replay-safe and does not acknowledge intervening updates',async t=>{
 const {db,store}=await fixture(t);const first=store.token();assert(store.failed(first,'timeout'));assert.equal(store.failed(first,'token=SECRET'),false);
 assert.equal(store.status().last_error,'timeout');assert.equal(store.status().failures,1);
 db.exec("UPDATE categories SET name='New' WHERE id=1");assert(store.acknowledge(first));assert(store.status().pending);const attempts=store.status().attempts;assert.equal(store.acknowledge(first),false);assert.equal(store.status().attempts,attempts);
 const latest=store.token();assert(store.acknowledge(latest));assert.equal(store.status().pending,false);assert.equal(store.status().pending_since,0);assert.equal(store.status().last_error,'');
 assert.equal(store.acknowledge({...latest,generation:latest.generation+1}),false);assert.equal(store.acknowledge({...latest,epoch:'0'.repeat(32)}),false);
 assert.equal(db.prepare('SELECT count(*) n FROM html_invalidation').get().n,1);
 assert(!JSON.stringify(store.status()).includes('Public writer'));assert.throws(()=>db.exec('DELETE FROM html_invalidation'),/cannot be deleted/);
});
test('private routes and responses remain ineligible; errors or stale read transactions fail closed',async t=>{
 const {db,store}=await fixture(t);
 for(const request of [new Request('https://arenaturka.com/admin'),new Request('https://arenaturka.com/initial?preview'),new Request('https://arenaturka.com/initial',{headers:{Cookie:'arena_member=invalid'}}),new Request('https://arenaturka.com/api/polls/1')])assert.equal(store.begin(request),null);
 const token=store.begin(req());assert(token);assert.equal(store.canStore(req(),html(),token),false);assert.equal(store.canStore(req(),new Response('Private',{headers:{'Content-Type':'text/html','Cache-Control':'private, no-cache'}}),token,{publicRouteVerified:true}),false);
 assert.equal(store.canStore(req(),html(),token,{publicRouteVerified:true,setCookie:true}),false);
 db.exec('BEGIN');assert.throws(()=>store.current(token),/autocommit/);db.exec('ROLLBACK');
 const other=new DatabaseSync(':memory:');assert.throws(()=>createHtmlInvalidation(other),/no such table/);other.close();
});
test('every content dependency has three SQL triggers, while session and worker bookkeeping are excluded',async t=>{
 const {db,store}=await fixture(t);
 const tables=['posts','pages','post_slug_history','page_slug_history','categories','category_order','tags','post_tags','source_hashtag_relations','comments','guest_comments','media','media_albums','media_album_items','members','member_login_history','member_groups','member_avatars','member_avatar_presets','settings','polls','poll_options','poll_votes','games','post_games','discovery_modified','content_versions','game_match_state'];
 for(const table of tables)assert.equal(db.prepare("SELECT count(*) n FROM sqlite_master WHERE type='trigger' AND tbl_name=? AND name GLOB 'html_dirty_*'").get(table).n,3,table);
 const before=store.token();db.exec("INSERT INTO member_sessions VALUES('private-session',1,'private-csrf',0); UPDATE member_sessions SET csrf='another-secret'; INSERT INTO background_worker_state VALUES(1,1,1)");assert.deepEqual(store.token(),before);
 for(const sql of ["UPDATE comments SET content='none' WHERE id=-999", "UPDATE game_match_state SET next_at=12345 WHERE post_id=1"])db.exec(sql);assert.deepEqual(store.token(),before);
});
test('concurrent processes serialize writes; committed state survives a crash and uncommitted state rolls back',async t=>{
 const {path,db,store}=await fixture(t);
 const child=code=>spawn(process.execPath,['--input-type=module','-e',`import {DatabaseSync} from 'node:sqlite';const db=new DatabaseSync(process.argv[1]);db.exec('PRAGMA foreign_keys=ON;PRAGMA busy_timeout=0');${code}`,path],{stdio:['ignore','pipe','pipe','ipc']});
 const start=store.token();
 const a=child(`db.exec("BEGIN IMMEDIATE; UPDATE categories SET name='Writer A' WHERE id=1");process.send('locked');process.on('message',()=>{db.exec('COMMIT');db.close();process.exit(0);});`);t.after(()=>{if(a.exitCode===null)a.kill('SIGKILL');});await once(a,'message');
 assert.deepEqual(store.token(),start,'reader sees committed WAL state while other writer holds lock');
 assert.throws(()=>db.exec("UPDATE categories SET description='Writer B' WHERE id=1"),error=>error.errcode===5||error.code==='SQLITE_BUSY');assert.deepEqual(store.token(),start);
 a.send('commit');await once(a,'exit');db.exec("UPDATE categories SET description='Writer B' WHERE id=1");assert.equal(store.token().generation,start.generation+2);
 const committed=store.token();const b=child(`db.exec("BEGIN IMMEDIATE; UPDATE categories SET name='Crash' WHERE id=1");process.send('locked');setInterval(()=>{},1000);`);t.after(()=>{if(b.exitCode===null)b.kill('SIGKILL');});await once(b,'message');b.kill('SIGKILL');await once(b,'exit');assert.deepEqual(store.token(),committed);
 const c=child(`db.exec("UPDATE categories SET name='Durable' WHERE id=1");process.send('committed');setInterval(()=>{},1000);`);t.after(()=>{if(c.exitCode===null)c.kill('SIGKILL');});await once(c,'message');c.kill('SIGKILL');await once(c,'exit');
 const reopened=new DatabaseSync(path);try{const restarted=createHtmlInvalidation(reopened);assert.equal(restarted.token().generation,committed.generation+1);assert(restarted.status().pending);assert.equal(verifyMigrations(reopened).version,31);}finally{reopened.close();}
});
test('v25 upgrade preserves every existing row and previous writer invalidation requires no new JS functions',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'arena-invalidation-upgrade-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const old=join(dir,'v25');mkdirSync(old);
 const manifest=JSON.parse(readFileSync('src/lib/migrations/manifest.json','utf8'));manifest.migrations=manifest.migrations.slice(0,25);writeFileSync(join(old,'manifest.json'),JSON.stringify(manifest));for(const m of manifest.migrations)writeFileSync(join(old,m.name),readFileSync(resolve('src/lib/migrations',m.name)));
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());await migrate(db,{directory:old});db.exec("INSERT INTO categories VALUES(99,'Keep','','keep');INSERT INTO settings VALUES('private-fixture','do-not-copy')");
 const snapshot=()=>Object.fromEntries(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT GLOB 'public_search_fts*' AND name NOT IN ('schema_migrations','html_invalidation','category_covers','partnership_payments','post_review_requests','post_likes','post_like_claims','post_like_limits','game_search_revision') ORDER BY name").all().map(r=>[r.name,db.prepare('SELECT * FROM "'+r.name+'"').all()]));const before=snapshot();await migrate(db);assert.deepEqual(snapshot(),before);
 assert.equal(verifyMigrations(db,{directory:old}).version,31);assert.equal((await migrate(db,{directory:old})).applied,0);
 const store=createHtmlInvalidation(db),token=store.token();db.exec("UPDATE categories SET name='Old application writer' WHERE id=99");assert(!store.current(token));assert(!JSON.stringify(store.status()).includes('do-not-copy'));
});
test('an asynchronous render cannot publish its old snapshot after a separate connection commits',async t=>{
 const {path,db,store}=await fixture(t);const writer=new DatabaseSync(path);t.after(()=>writer.close());
 let finish;const barrier=new Promise(resolve=>finish=resolve);
 const render=(async()=>{const fence=store.begin(req());const body=db.prepare('SELECT title FROM posts WHERE id=1').get().title;await barrier;return {body,fence,storeAllowed:store.canStore(req(),html(),fence,{publicRouteVerified:true})};})();
 writer.exec("UPDATE posts SET title='Changed during SSR' WHERE id=1");finish();const old=await render;assert.equal(old.body,'Initial');assert.equal(old.storeAllowed,false);
 // Even if a provider put races AFTER the last check, the old generation key
 // cannot satisfy a later fresh lookup. No real cache/provider is installed.
 const checked=store.token();assert(store.current(checked));writer.exec("UPDATE posts SET status='draft' WHERE id=1");const lateEntry={token:checked};assert(!store.current(lateEntry.token));
 assert(!store.current({...store.token(),epoch:'0'.repeat(32)}));
});
