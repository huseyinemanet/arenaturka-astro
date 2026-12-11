import {spawn} from 'node:child_process';
import test,{after,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-history-'));process.env.DATA_DIR=dir;
const {db,one,run}=await import('../src/lib/db.mjs');
const {contentVersion,contentHistory,withContentWrite}=await import('../src/lib/content-history.mjs');
const {POST}=await import('../src/pages/api/manage.ts');
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
beforeEach(()=>{
 run('DELETE FROM post_slug_history');run('DELETE FROM post_tags');run('DELETE FROM posts');run('DELETE FROM pages');run('DELETE FROM tags');run('DELETE FROM members');run('DELETE FROM categories');
 run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'editor','Editor',1)");run("INSERT INTO categories(id,name,slug) VALUES(1,'Category','category')");
 run("INSERT INTO tags(id,name,normalized,letter,source_usage_count,created_at) VALUES(1,'One','one','o',0,1),(2,'Two','two','t',0,1)");
});
async function submit(fields,{admin={auth_kind:'member',member_id:1,role:'admin',csrf:'test',username:'Editor A'},native=false}={}){
 const form=new FormData();for(const [key,value] of Object.entries({csrf:'test',...fields}))for(const entry of Array.isArray(value)?value:[value])form.append(key,String(entry));
 return POST({request:new Request('https://arenaturka.com/api/manage',{method:'POST',body:form,headers:native?{}:{Accept:'application/json'}}),locals:{admin},redirect:(location,status)=>new Response(null,{status,headers:{location}})});
}
const postBase={action:'save-post',title:'Original',slug:'history-post',content:'<p>Original</p>',excerpt:'Original excerpt',category_id:1,author_id:1,status:'published',tag_picker:'1',tag_ids:['1','2']};
const pageBase={action:'save-page',title:'Original page',slug:'history-page',content:'<p>Original page</p>',status:'published',footer_visible:'1'};
async function create(kind){const response=await submit(kind==='post'?postBase:pageBase);assert.equal(response.status,200);const body=await response.json();const id=Number(body.location.match(/\/(\d+)\?/)[1]);return {id,version:body.version};}
for(const kind of ['post','page']){
 test(`${kind}: two stale tabs cannot overwrite content, tags, metadata or publication state`,async()=>{
  const base=kind==='post'?postBase:pageBase,{id,version}=await create(kind),initial=contentHistory(kind,id);
  assert.equal(initial.length,1,'one coherent initial aggregate snapshot');
  assert.equal((await submit({...base,id,version,title:'Editor A',content:'<p>Correction A</p>'})).status,200);
  const currentVersion=contentVersion(kind,id),history=contentHistory(kind,id);
  assert.equal(history.length,2,'one history entry per logical save, including tags');
  const stale=await submit({...base,id,version,title:'Stale B'});assert.equal(stale.status,409);assert.equal((await stale.json()).conflict,true);
  assert.equal(one(`SELECT title FROM ${kind==='post'?'posts':'pages'} WHERE id=?`,id).title,'Editor A');assert.equal(contentVersion(kind,id),currentVersion);assert.deepEqual(contentHistory(kind,id),history);
  assert.equal((await submit({...base,id,title:'Missing version'})).status,409);
  const action=kind==='post'?'archive-post':'trash-page';assert.equal((await submit({action,id,version:currentVersion})).status,200);
  assert.equal((await submit({...base,id,version:currentVersion})).status,409);assert.equal(one(`SELECT status FROM ${kind==='post'?'posts':'pages'} WHERE id=?`,id).status,kind==='post'?'archived':'trash');
  assert.equal((await submit({action:kind==='post'?'delete-post':'delete-page',id,version:currentVersion,confirm:'yes'})).status,409);
 });
 test(`${kind}: restore creates a new draft, retains current content in history and rejects stale restore`,async()=>{
  const base=kind==='post'?postBase:pageBase,{id,version}=await create(kind),snapshot=contentHistory(kind,id)[0];
  await submit({...base,id,version,title:'New title',slug:kind+'-changed',content:'<p>New version</p>',tag_ids:['2']});
  const updated=contentVersion(kind,id),restore={action:'restore-content-revision',kind,id,version:updated,target_version:snapshot.version,confirm:'yes'};
  assert.equal((await submit({...restore,confirm:'no'})).status,400);assert.equal((await submit(restore,{admin:null})).status,403);assert.equal((await submit({...restore,csrf:'wrong'})).status,403);
  assert.equal((await submit(restore)).status,200);const row=one(`SELECT * FROM ${kind==='post'?'posts':'pages'} WHERE id=?`,id);
  assert.equal(row.title,base.title);assert.equal(row.content,base.content);assert.equal(row.status,'draft');assert.equal(row.created_at,snapshot.snapshot.created_at);assert.ok(contentVersion(kind,id)>updated);
  assert.ok(contentHistory(kind,id).some(entry=>entry.snapshot.title==='New title'));assert.equal(contentHistory(kind,id)[0].operation,'restore');
  if(kind==='post')assert.deepEqual(db.prepare('SELECT tag_id FROM post_tags WHERE post_id=? ORDER BY tag_id').all(id).map(row=>row.tag_id),[1,2]);
  assert.equal((await submit(restore)).status,409);assert.equal((await submit({...restore,version:contentVersion(kind,id),target_version:999999})).status,404);
 });
}
test('draft autosummary keeps word boundaries and saved toolbar formatting',async()=>{
 const response=await submit({...postBase,status:'draft',excerpt:'  \n  ',content:'<p>Bir<br>iki <strike>üç</strike></p><p><a href="tel:123">Dört</a></p>'});
 assert.equal(response.status,200);
 const saved=one('SELECT excerpt,content,status FROM posts WHERE slug=?',postBase.slug);
 assert.equal(saved.excerpt,'Bir iki üç Dört');
 assert.equal(saved.status,'draft');
 assert.match(saved.content,/<s>üç<\/s>/);
 assert.match(saved.content,/href="tel:123"/);
});
test('database triggers protect editor versions after worker, legacy image, tag and page-order writes',async()=>{
 const {id,version}=await create('post');run('UPDATE posts SET content=? WHERE id=?','<p>Worker metadata</p>',id);assert.ok(contentVersion('post',id)>version);assert.equal((await submit({...postBase,id,version})).status,409);
 const next=contentVersion('post',id);run('DELETE FROM post_tags WHERE post_id=? AND tag_id=1',id);assert.ok(contentVersion('post',id)>next);assert.deepEqual(contentHistory('post',id)[0].snapshot.tags,[2]);
 const {id:page,version:pageVersion}=await create('page');run('UPDATE pages SET menu_order=99 WHERE id=?',page);assert.ok(contentVersion('page',page)>pageVersion);
 const searchVersion=contentVersion('post',id);run('UPDATE posts SET search_text=? WHERE id=?','rebuilt index',id);assert.equal(contentVersion('post',id),searchVersion);
});
test('failed aggregate update rolls back content, version, history, tags and actor context',async()=>{
 const {id,version}=await create('post'),before=contentHistory('post',id);
 db.exec("CREATE TRIGGER reject_history_save BEFORE INSERT ON post_tags BEGIN SELECT RAISE(ABORT,'deliberate failure'); END");
 try{await assert.rejects(submit({...postBase,id,version,title:'Must roll back'}),/deliberate failure/);}finally{db.exec('DROP TRIGGER reject_history_save');}
 assert.equal(one('SELECT title FROM posts WHERE id=?',id).title,'Original');assert.equal(contentVersion('post',id),version);assert.deepEqual(contentHistory('post',id),before);assert.equal(one('SELECT count(*) n FROM content_write_context').n,0);
});
test('history is bounded, permanently deleted with its content, and IDs can be reused safely',async()=>{
 const {id}=await create('page');for(let n=0;n<60;n++)run('UPDATE pages SET title=? WHERE id=?','Version '+n,id);
 assert.equal(contentHistory('page',id).length,50);
 const v=contentVersion('page',id);await submit({action:'trash-page',id,version:v});assert.equal((await submit({action:'delete-page',id,version:contentVersion('page',id),confirm:'yes'})).status,200);
 assert.equal(contentHistory('page',id).length,0);assert.equal(contentVersion('page',id),0);
 const replacement=await create('page');assert.equal(replacement.id,id);assert.ok(replacement.version>v);assert.equal((await submit({...pageBase,id,version:v,title:'Deleted tab'})).status,409);assert.equal(contentHistory('page',replacement.id).length,1);
});
test('read-only revision preview escapes stored HTML and renders guarded draft restore controls',async()=>{
 const {id,version}=await create('post');await submit({...postBase,id,version,title:'Second'});
 const {astroRenderer}=await import('./helpers/render-astro.mjs');const renderer=await astroRenderer();try{
  const html=await renderer.render('src/components/ContentHistory.astro',{kind:'post',id,version:contentVersion('post',id),csrf:'test'});
  assert.match(html,/restore-content-revision/);assert.match(html,/target_version/);assert.match(html,/Taslak olarak geri yükle/);assert.match(html,/Güncel sürümle karşılaştır/);assert.doesNotMatch(html,/<p>Original<\/p>/);
 }finally{await renderer.close();}
});
test('editor conflict handling preserves the form, exposes current record and exports draft without CSRF',()=>{
 const source=readFileSync('src/lib/post-editor.ts','utf8');assert.match(source,/conflict\.hidden=!result\.conflict/);assert.match(source,/key!=='csrf'/);assert.match(source,/saving=false;save.disabled=false;form!.inert=false/);
});

test('simultaneous processes with the same version permit exactly one atomic writer',async()=>{
 const {id,version}=await create('page');
 const source=`import {db,run} from ${JSON.stringify(new URL('../src/lib/db.mjs',import.meta.url).href)};import {withContentWrite} from ${JSON.stringify(new URL('../src/lib/content-history.mjs',import.meta.url).href)};import {retryDatabaseWrite} from ${JSON.stringify(new URL('../src/lib/database-admission.mjs',import.meta.url).href)};try{const result=await retryDatabaseWrite(()=>withContentWrite('page',${id},${version},'concurrent','save',()=>{run('UPDATE pages SET title=? WHERE id=?',process.argv[1],${id});Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,75);return {id:${id}}}));console.log(JSON.stringify(result))}finally{db.close()}`;
 const writer=name=>new Promise((resolve,reject)=>{const child=spawn(process.execPath,['--input-type=module','-e',source,name],{env:{...process.env,DATA_DIR:dir},stdio:['ignore','pipe','pipe']});let output='',error='';child.stdout.on('data',chunk=>output+=chunk);child.stderr.on('data',chunk=>error+=chunk);child.on('error',reject);child.on('exit',code=>code===0?resolve(JSON.parse(output.trim())):reject(new Error(error)));});
 const results=await Promise.all([writer('Writer A'),writer('Writer B')]);assert.equal(results.filter(result=>result.conflict).length,1);assert.equal(results.filter(result=>result.id).length,1);assert.equal(contentHistory('page',id).length,2);assert.equal(contentVersion('page',id),version+1);
});
test('a history restore cannot take a slug reserved by another content record',async()=>{
 const {id,version}=await create('post'),baseline=contentHistory('post',id)[0];
 await submit({...postBase,id,version,slug:'renamed-for-history'});
 // Even after a stale alias is deliberately removed, a new owner's slug wins.
 run('DELETE FROM post_slug_history WHERE post_id=?',id);const second=await submit({...postBase,slug:'history-post',title:'New owner'});assert.equal(second.status,200);
 const current=contentVersion('post',id),response=await submit({action:'restore-content-revision',kind:'post',id,version:current,target_version:baseline.version,confirm:'yes'});assert.equal(response.status,409);assert.equal(one('SELECT slug FROM posts WHERE id=?',id).slug,'renamed-for-history');assert.equal(contentVersion('post',id),current);
});

test('restoring historical content preserves exact HTML and an intentionally empty excerpt',async()=>{
 const {id}=await create('post');run("UPDATE posts SET excerpt='',content=? WHERE id=?",'<p class="legacy-layout">Preserved HTML</p>',id);
 const original=contentHistory('post',id)[0];await submit({...postBase,id,version:contentVersion('post',id),title:'Later'});
 const response=await submit({action:'restore-content-revision',kind:'post',id,version:contentVersion('post',id),target_version:original.version,confirm:'yes'});assert.equal(response.status,200);
 const restored=one('SELECT excerpt,content FROM posts WHERE id=?',id);assert.equal(restored.excerpt,'');assert.equal(restored.content,original.snapshot.content);
});

test('list publication preserves saved content and rejects stale, unauthorized and non-draft requests',async()=>{
 const {id}=await create('post');
 await submit({action:'restore-post',id,version:contentVersion('post',id)});
 const version=contentVersion('post',id),before=one('SELECT * FROM posts WHERE id=?',id),history=contentHistory('post',id);
 const fields={action:'publish-post',id,version};
 assert.equal((await submit(fields,{admin:null})).status,403);
 assert.equal((await submit({...fields,csrf:'wrong'})).status,403);
 assert.equal((await submit({...fields,version:version-1})).status,409);
 assert.equal((await submit({...fields,version:''})).status,409);
 assert.equal(one('SELECT status FROM posts WHERE id=?',id).status,'draft');
 const response=await submit(fields);assert.equal(response.status,200);
 const body=await response.json();assert.equal(body.message,'Haber yayınlandı.');assert.equal(body.location,'/admin/haberler?durum=draft');
 const after=one('SELECT * FROM posts WHERE id=?',id);
 assert.deepEqual({...after,status:before.status,updated_at:before.updated_at},{...before});
 assert.equal(after.status,'published');assert.ok(contentVersion('post',id)>version);
 assert.equal(contentHistory('post',id).length,history.length+1);assert.equal(contentHistory('post',id)[0].operation,'publish-post');
 assert.equal((await submit(fields)).status,409);
 assert.equal((await submit({...fields,version:contentVersion('post',id)})).status,409);
 await submit({action:'archive-post',id,version:contentVersion('post',id)});
 assert.equal((await submit({...fields,version:contentVersion('post',id)})).status,409);
 assert.equal((await submit({...fields,id:0})).status,400);
});
