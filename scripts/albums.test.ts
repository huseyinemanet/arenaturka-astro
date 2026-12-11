import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-albums-'));process.env.DATA_DIR=dir;
const {db,run,one,all}=await import('../src/lib/db.mjs');
const {writeDatabase}=await import('../src/lib/db-write.mjs');
const {saveAlbum,deleteAlbum,loadAlbum,listAlbums,validateAlbumContent,renderAlbums,albumUsage}=await import('../src/lib/albums.mjs');
const {albumHtml,albumReferences}=await import('../src/lib/album-html.mjs');
const {cleanHtml}=await import('../src/lib/core.mjs');
const {normalizeContent}=await import('../src/lib/content.mjs');
const {POST}=await import('../src/pages/api/manage');
const {deleteMedia}=await import('../src/lib/delete-media.mjs');
const admin={auth_kind:'member',member_id:1,role:'admin',admin_id:1,username:'album-test',token_hash:'fixture',expires_at:4102444800,csrf:'valid'};
run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'album-test','Test',1)");run("INSERT INTO categories VALUES(1,'Test','','test')");
for(let id=1;id<=201;id++)run('INSERT INTO media(id,filename,sha256,mime,size,created_at,alt,caption,cloudinary_url) VALUES(?,?,?,?,?,?,?,?,?)',id,id+'.png','hash'+id,'image/png',100,1,'Photo '+id,'Caption '+id,'https://res.cloudinary.com/dr0lghkx2/image/upload/v123/albums/'+id+'.png');
const send=async(fields:Record<string,string>,csrf='valid',auth=true)=>{const form=new FormData();Object.entries({csrf,...fields}).forEach(([k,v])=>form.set(k,v));return POST({request:new Request('https://arenaturka.com/api/manage',{method:'POST',body:form,headers:{Accept:'application/json'}}),locals:{admin:auth?admin:null},redirect:(p,s)=>new Response(null,{status:s,headers:{Location:p}})} as any);};
let id='';
test('Album save validates members, deduplicates and saves one atomic ordered collection',async()=>{
 const result=await writeDatabase(()=>saveAlbum({name:'GT6',mediaIds:[1,2,3,4,5,6,7,8]}));id=result.id;assert.match(id,/^[a-f0-9]{32}$/);
 assert.deepEqual(loadAlbum(id).items.map(i=>i.id),[1,2,3,4,5,6,7,8]);
 assert.equal((await writeDatabase(()=>saveAlbum({name:'',mediaIds:[]}))).status,400);
 assert.equal((await writeDatabase(()=>saveAlbum({name:'x',mediaIds:[1,1]}))).status,400);
 assert.equal((await writeDatabase(()=>saveAlbum({name:'x',mediaIds:Array.from({length:201},(_,i)=>i+1)}))).status,400);
 assert.equal((await writeDatabase(()=>saveAlbum({id,name:'Bad',mediaIds:[999],version:1}))).status,409);assert.equal(loadAlbum(id).version,1);
 const other=await writeDatabase(()=>saveAlbum({name:'Other',mediaIds:[1]}));assert.equal(loadAlbum(other.id).items[0].id,1);
 assert.equal((await writeDatabase(()=>saveAlbum({id,name:'Bad',mediaIds:[],version:0}))).conflict,true);
});
test('Failed membership insert rolls back album metadata, version and the full previous order',async()=>{
 const before=JSON.stringify(loadAlbum(id));
 db.exec("CREATE TRIGGER album_test_failure BEFORE INSERT ON media_album_items WHEN NEW.media_id=9 BEGIN SELECT RAISE(ABORT,'synthetic album failure'); END;");
 try{await assert.rejects(writeDatabase(()=>saveAlbum({id,name:'Should roll back',version:1,mediaIds:[8,9]})),/synthetic album failure/);assert.equal(JSON.stringify(loadAlbum(id)),before);}finally{db.exec('DROP TRIGGER album_test_failure');}
});
test('Canonical parser strips untrusted preview; six-grid and full payload stay separate',()=>{
 const base=loadAlbum(id);for(const count of [1,2,6,7,200]){const sample={...base,items:Array.from({length:count},(_,i)=>base.items[i%8])};const html=albumHtml(sample);assert.equal((html.match(/<img /g)||[]).length,Math.min(count,6));if(count>6)assert(html.includes('+'+(count-6)+' fotoğraf'));}
 const album=loadAlbum(id),fallback=albumHtml(album),runtime=renderAlbums('<p>Before</p>'+fallback+'<p>After</p>');
 assert.equal((fallback.match(/<img /g)||[]).length,6);assert.match(fallback,/\+2 fotoğraf/);assert(!fallback.includes('arena-album-data'));
 assert.equal((runtime.match(/<img /g)||[]).length,6);assert.match(runtime,/Caption 8/);assert.match(runtime,/data-album-index="6"/);assert.deepEqual(albumReferences(normalizeContent(cleanHtml(fallback))),[id]);
 const forged=fallback.replace('Photo 1','forged').replace('GT6','fake');assert.equal(validateAlbumContent(cleanHtml(forged)).content,fallback);
 assert.equal(validateAlbumContent('<div class="arena-album arena-album-ref-'+('f'.repeat(32))+'">bad</div>').status,409);
 assert.equal(validateAlbumContent('<div class="arena-album arena-album-ref-x">bad</div>').status,409);
 assert(!albumHtml({...album,name:'<script>evil</script>'}).includes('<script>'));
});
test('Content saves validate inside transaction; library/album deletion includes history; album save never rewrites posts',async()=>{
 const saved=await send({action:'save-post',title:'GT6 album',content:'<p>Before</p>'+albumHtml(loadAlbum(id))+'<p>After</p>',category_id:'1',author_id:'1',status:'published',tags:'album-tag',cover:'https://res.cloudinary.com/dr0lghkx2/image/upload/v123/albums/1.png'});assert.equal(saved.status,200);
 const post=one('SELECT * FROM posts WHERE title=?','GT6 album'),before=JSON.stringify(post),v=one("SELECT version FROM content_versions WHERE kind='post' AND entity_id=?",post.id).version;
 assert(albumUsage(id).some(u=>u.current&&u.status==='published'));assert.match(albumUsage(id).find(u=>u.id===post.id).thumbnail,/c_limit,w_160,f_webp,q_auto:good/);
 assert.equal(one('SELECT count(*) n FROM media_album_usage u WHERE revision>0 AND NOT EXISTS(SELECT 1 FROM content_revisions r WHERE r.kind=u.kind AND r.entity_id=u.entity_id AND r.version=u.revision)').n,0);
 assert.equal(deleteMedia(1).status,409);assert.throws(()=>run('DELETE FROM media WHERE id=1'),/album/);
 assert.equal((await writeDatabase(()=>deleteAlbum(id,1))).status,409);
 assert.equal((await writeDatabase(()=>saveAlbum({id,name:'GT6',version:1,mediaIds:[]}))).status,409);
 await writeDatabase(()=>saveAlbum({id,name:'GT6 updated',version:1,mediaIds:[8,7,6,5,4,3,2,1,9]}));
 assert.equal(JSON.stringify(one('SELECT * FROM posts WHERE id=?',post.id)),before);assert.equal(one("SELECT version FROM content_versions WHERE kind='post' AND entity_id=?",post.id).version,v);
 assert.match(renderAlbums(post.content),/\+3 fotoğraf/);assert(renderAlbums(post.content).indexOf('Photo 8')<renderAlbums(post.content).indexOf('Photo 7'));
 run('UPDATE posts SET content=? WHERE id=?','<p>Removed</p>',post.id);assert(albumUsage(id).every(u=>!u.current&&u.history>0));
 assert.equal((await writeDatabase(()=>deleteAlbum(id,2))).status,409);assert.throws(()=>run('DELETE FROM media_albums WHERE id=?',id),/used/);
 run('DELETE FROM post_tags WHERE post_id=?',post.id);run('DELETE FROM posts WHERE id=?',post.id);assert.equal(albumUsage(id).length,0);
});
test('Admin API contracts enforce authorization, CSRF, bounds, conflict and preserve the current album',async()=>{
 const {GET}=await import('../src/pages/api/albums/index');const {GET:detail}=await import('../src/pages/api/albums/[id]');
 assert.equal(GET({url:new URL('https://arenaturka.com/api/albums'),locals:{admin:null}} as any).status,401);
 assert.equal((await send({action:'save-album',name:'x',media_ids:'[1]'},'wrong')).status,403);
 assert.equal((await send({action:'save-album',name:'x',media_ids:'[1]'},'valid',false)).status,403);
 assert.equal((await send({action:'save-album',name:'x',media_ids:'invalid'})).status,400);
 const stale=await send({action:'save-album',id,name:'stale',version:'1',media_ids:'[1]'});assert.equal(stale.status,409);assert.equal((await stale.json()).conflict,true);assert.equal(loadAlbum(id).name,'GT6 updated');
 const response=GET({url:new URL('https://arenaturka.com/api/albums?q=GT6&page=999'),locals:{admin}} as any);assert.equal(response.headers.get('Cache-Control'),'private, no-store');assert.equal((await response.json()).items.length,1);
 assert.equal(detail({params:{id:'invalid'},locals:{admin}} as any).status,404);
 const created=await send({action:'save-album',name:'Empty',media_ids:'[]'});assert.equal(created.status,200);const location=(await created.json()).location;const emptyId=location.split('/').at(-1).split('?')[0];assert.equal(loadAlbum(emptyId).items.length,0);
 const deleted=await send({action:'delete-album',id:emptyId,version:'1',confirm:'yes'});assert.equal(deleted.status,200);assert.equal(loadAlbum(emptyId),null);
 const full=await writeDatabase(()=>saveAlbum({name:'Full',mediaIds:Array.from({length:200},(_,i)=>i+1)}));assert.equal(loadAlbum(full.id).items.length,200);assert.match(renderAlbums(albumHtml(loadAlbum(full.id))),/\+194 fotoğraf/);
});
test('Page and revision triggers track old-reader SQL writes and never remove another revision reference',async()=>{
 const {savePage}=await import('../src/lib/pages.mjs');const saved=savePage({title:'Album page',content:albumHtml(loadAlbum(id)),status:'draft',footer_visible:'0',version:0});assert(saved.id);
 run('UPDATE pages SET content=? WHERE id=?','<p>No album</p>',saved.id);assert(albumUsage(id).some(u=>u.kind==='page'&&!u.current&&u.history));
 run('DELETE FROM pages WHERE id=?',saved.id);assert(!albumUsage(id).some(u=>u.kind==='page'));
 const result=await writeDatabase(()=>deleteAlbum(id,2));assert(result.deleted);assert(one('SELECT 1 FROM media WHERE id=9'));
});
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
