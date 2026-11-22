import test,{after,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-newsroom-'));process.env.DATA_DIR=dir;
const {db,one,all,run}=await import('../src/lib/db.mjs');
const {contentVersion,contentHistory}=await import('../src/lib/content-history.mjs');
const {GET,POST}=await import('../src/pages/api/newsroom/drafts.ts');
const manage=(await import('../src/pages/api/manage.ts')).POST;
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
beforeEach(()=>{
 for(const table of ['newsroom_drafts','post_games','game_match_state','games','post_slug_history','post_tags','posts','tags','members','categories'])run('DELETE FROM '+table);
 run("INSERT INTO games(id,igdb_id,name,url) VALUES(1,100,'Test Game','https://www.igdb.com/games/test')");
 run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'editor','Editor',1)");run("INSERT INTO categories(id,name,slug) VALUES(1,'Category','category')");
 run("INSERT INTO tags(id,name,normalized,letter,source_usage_count,created_at) VALUES(1,'One','one','o',0,1),(2,'Two','two','t',0,1)");
});
const admin={csrf:'test',username:'Newsroom'};
const base={event_key:'2026-10-31/game-reveal',title:'Taslak haber',content:'<p>İlk metin</p>',excerpt:'Kısa özet',category_id:1,author_id:1,tag_ids:[2,1],cover:'/media/'+'a'.repeat(24)+'.jpg',game_id:1};
async function save(fields,{who=admin,raw}={}){
 const response=await POST({request:new Request('https://arenaturka.com/api/newsroom/drafts',{method:'POST',headers:{'Content-Type':'application/json'},body:raw??JSON.stringify({csrf:'test',...fields})}),locals:{admin:who}});
 return {status:response.status,body:await response.json()};
}
async function read(query){const response=GET({url:new URL('https://arenaturka.com/api/newsroom/drafts?'+new URLSearchParams(query)),locals:{admin}});return {status:response.status,body:await response.json()};}
const count=()=>one('SELECT count(*) n FROM posts').n;

test('creates a draft with tags, binds the event key and records a newsroom history entry',async()=>{
 const created=await save(base);
 assert.equal(created.status,201);assert.equal(created.body.ok,true);assert.equal(created.body.status,'draft');assert.equal(created.body.replayed,false);
 const post=one('SELECT * FROM posts WHERE id=?',created.body.id);
 assert.equal(post.status,'draft');assert.equal(post.title,'Taslak haber');assert.equal(post.slug,'taslak-haber');
 assert.deepEqual(all('SELECT tag_id FROM post_tags WHERE post_id=? ORDER BY tag_id',post.id).map(row=>row.tag_id),[1,2]);
 assert.equal(created.body.version,contentVersion('post',post.id));
 assert.equal(contentHistory('post',post.id)[0].operation,'newsroom-draft');assert.equal(contentHistory('post',post.id).length,1);
 const reread=await read({id:post.id,event_key:base.event_key});
 assert.equal(reread.body.csrf,'test');assert.equal(reread.body.draft.status,'draft');assert.equal(reread.body.draft.version,created.body.version);
 assert.deepEqual(reread.body.binding,{id:post.id,exists:true,status:'draft',version:created.body.version,unchanged_since_write:true});
 assert.equal((await read({event_key:'unknown'})).body.binding,null);
 assert.ok(!JSON.stringify(one('SELECT * FROM newsroom_drafts')).includes(base.event_key),'event keys are stored hashed');
});

test('idempotent retry by event_key never creates a second draft',async()=>{
 const first=await save(base),retry=await save(base);
 assert.equal(retry.status,200);assert.equal(retry.body.replayed,true);assert.equal(retry.body.id,first.body.id);assert.equal(retry.body.version,first.body.version);
 assert.equal(count(),1);assert.equal(contentHistory('post',first.body.id).length,1);
 const changed=await save({...base,title:'Başka başlık'});
 assert.equal(changed.status,409);assert.equal(changed.body.code,'already_created');assert.equal(changed.body.id,first.body.id);assert.equal(count(),1);
 const simultaneous=await Promise.all([save({...base,event_key:'parallel',title:'Paralel'}),save({...base,event_key:'parallel',title:'Paralel'})]);
 assert.equal(new Set(simultaneous.map(result=>result.body.id)).size,1);assert.deepEqual(simultaneous.map(result=>result.body.ok),[true,true]);assert.equal(count(),2);
});

test('updates require the captured version; stale saves return 409 and the own retry is replayed',async()=>{
 const created=await save(base),id=created.body.id,version=created.body.version;
 const missing=await save({...base,id});assert.equal(missing.status,409);assert.equal(missing.body.code,'conflict');
 const updated=await save({...base,id,version,content:'<p>Güncel metin</p>',tag_ids:[1]});
 assert.equal(updated.status,200);assert.equal(updated.body.replayed,false);assert.ok(updated.body.version>version);
 assert.deepEqual(all('SELECT tag_id FROM post_tags WHERE post_id=?',id).map(row=>row.tag_id),[1]);
 const retry=await save({...base,id,version,content:'<p>Güncel metin</p>',tag_ids:[1]});
 assert.equal(retry.status,200);assert.equal(retry.body.replayed,true);assert.equal(retry.body.version,updated.body.version);
 const stale=await save({...base,id,version,content:'<p>Eski sekme</p>'});
 assert.equal(stale.status,409);assert.equal(stale.body.code,'conflict');
 assert.equal(one('SELECT content FROM posts WHERE id=?',id).content,'<p>Güncel metin</p>');assert.equal(contentVersion('post',id),updated.body.version);
 // A human edit after the automation write makes the old request stale as well.
 run("UPDATE posts SET title='Editör düzeltmesi' WHERE id=?",id);
 const afterHuman=await save({...base,id,version,content:'<p>Güncel metin</p>',tag_ids:[1]});
 assert.equal(afterHuman.status,409);assert.equal(one('SELECT title FROM posts WHERE id=?',id).title,'Editör düzeltmesi');
 assert.equal((await read({event_key:base.event_key})).body.binding.unchanged_since_write,false);
 const keepSlug=await save({...base,id,version:contentVersion('post',id),title:'Yeni başlık'});
 assert.equal(keepSlug.status,200);assert.equal(one('SELECT slug FROM posts WHERE id=?',id).slug,'taslak-haber');
});

test('cover, tags and related game are mandatory and the game is linked',async()=>{
 const {cover,...noCover}=base,{tag_ids,...noTags}=base,{game_id,...noGame}=base;
 for(const bad of [noCover,{...base,cover:' '},noTags,{...base,tag_ids:[]},noGame,{...base,game_id:999}]){const r=await save({...bad,event_key:'req-'+Math.random()});assert.ok(r.status>=400,JSON.stringify(r.body));}
 assert.equal(count(),0);
 const ok=await save(base);assert.equal(ok.status,201);
 assert.equal(one('SELECT game_id n FROM post_games WHERE post_id=?',ok.body.id).n,1);
 assert.equal((await read({id:ok.body.id})).body.draft.game,1);
});

test('game is only required for the game section',async()=>{
 const {game_id,...noGame}=base;
 const bad=await save({...noGame,event_key:'sec-bad-'+Math.random(),section:'bilinmeyen'});assert.ok(bad.status>=400,JSON.stringify(bad.body));
 const gameSection=await save({...noGame,event_key:'sec-game-'+Math.random(),section:'oyun'});assert.ok(gameSection.status>=400,JSON.stringify(gameSection.body));
 const ok=await save({...noGame,event_key:'sec-ok-'+Math.random(),section:'otomobil'});assert.equal(ok.status,201,JSON.stringify(ok.body));
 assert.equal(one('SELECT COUNT(*) n FROM post_games WHERE post_id=?',ok.body.id).n,0);
});

test('explicit published status publishes a draft once and replays safely',async()=>{
 const draft=await save({...base,event_key:'to-publish',slug:'yayin-test'});
 assert.equal(one('SELECT status FROM posts WHERE id=?',draft.body.id).status,'draft');
 const request={...base,event_key:'to-publish',id:draft.body.id,version:draft.body.version,status:'published'};
 const first=await save(request);
 assert.equal(first.status,200);assert.equal(first.body.status,'published');
 assert.equal(one('SELECT status FROM posts WHERE id=?',draft.body.id).status,'published');
 const retry=await save(request);
 assert.equal(retry.status,200);assert.equal(retry.body.replayed,true);
 const edit=await save({...base,event_key:'to-publish',id:draft.body.id,version:contentVersion('post',draft.body.id),title:'Sonradan'});
 assert.equal(edit.status,409);assert.equal(edit.body.code,'not_draft');
});

test('published, archived and publication requests are refused without changes',async()=>{
 const form=new FormData();for(const [key,value] of Object.entries({action:'save-post',csrf:'test',title:'Yayında',slug:'yayinda',content:'<p>Yayında</p>',category_id:1,author_id:1,status:'published'}))form.append(key,String(value));
 const response=await manage({request:new Request('https://arenaturka.com/api/manage',{method:'POST',body:form,headers:{Accept:'application/json'}}),locals:{admin},redirect:(location,status)=>new Response(null,{status,headers:{location}})});
 const published=Number((await response.json()).location.match(/\/(\d+)\?/)[1]),version=contentVersion('post',published);
 const refused=await save({...base,id:published,version,title:'Üzerine yazma'});
 assert.equal(refused.status,409);assert.equal(refused.body.code,'not_draft');
 assert.equal(one('SELECT title,status FROM posts WHERE id=?',published).title,'Yayında');assert.equal(contentVersion('post',published),version);
 assert.equal(one('SELECT count(*) n FROM newsroom_drafts').n,0);
 run("UPDATE posts SET status='archived' WHERE id=?",published);
 assert.equal((await save({...base,id:published,version:contentVersion('post',published)})).body.code,'not_draft');
 for(const status of ['archived','scheduled']){const result=await save({...base,event_key:'publish-'+status,status});assert.equal(result.status,403);assert.equal(result.body.code,'draft_only');}
 const unknown=await save({...base,event_key:'unknown-field',publish_at:'2026-11-01T10:00'});assert.equal(unknown.status,400);
 assert.equal(count(),1);
 // A draft the automation created and a human then published is no longer replayable.
 const created=await save({...base,event_key:'later-published'});
 run("UPDATE posts SET status='published' WHERE id=?",created.body.id);
 const replay=await save({...base,event_key:'later-published'});assert.equal(replay.status,409);assert.equal(one('SELECT status FROM posts WHERE id=?',created.body.id).status,'published');assert.equal(count(),2);
});

test('authentication, CSRF, bindings, deletion and existing album/media contracts are enforced',async()=>{
 assert.equal((await save(base,{who:null})).status,401);
 assert.equal((await save({...base,csrf:'wrong'})).status,403);
 assert.equal((await save(base,{raw:'{'})).status,400);
 assert.equal(count(),0);
 const first=await save(base),second=await save({...base,event_key:'other',title:'İkinci'});
 const crossed=await save({...base,id:second.body.id,version:second.body.version});
 assert.equal(crossed.status,409);assert.equal(crossed.body.code,'bound_elsewhere');
 const album=await save({...base,event_key:'album',title:'Albüm',content:'<div class="arena-album arena-album-ref-'+'a'.repeat(32)+'"></div><p>Metin</p>'});
 assert.equal(album.status,409);assert.match(album.body.message,/Albüm/);
 assert.equal((await save({...base,event_key:'cover',title:'Kapak',cover:'https://example.com/a.jpg'})).status,400);
 const {deletePost}=await import('../src/lib/delete-content.mjs');deletePost(first.body.id);
 const recreate=await save(base);assert.equal(recreate.status,410);assert.equal(recreate.body.code,'deleted');assert.equal(count(),1);
 assert.equal((await read({id:first.body.id})).status,404);
});
