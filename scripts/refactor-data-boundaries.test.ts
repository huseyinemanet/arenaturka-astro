import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {AdminSession} from '../src/lib/session-types';
const dir=mkdtempSync(join(tmpdir(),'arena-data-boundaries-'));process.env.DATA_DIR=dir;
const {db,run}=await import('../src/lib/db.mjs');
const {resolvePublicRoute,publicArchive}=await import('../src/lib/public-routes.mjs');
const {loadPublicArchive}=await import('../src/lib/public-archive-data.mjs');
const {renderPublicArchive}=await import('../src/lib/public-archive-render.mjs');
const {publicRouteVisible,loadHomePosts,loadArticlePost,loadArticleDiscussion}=await import('../src/lib/public-page-data');
const {loadManagementSection}=await import('../src/lib/management-section-data');
const {loadSayfalar}=await import('../src/lib/management-data/sayfalar');
const {loadAnketler}=await import('../src/lib/management-data/anketler');
const {managementActions}=await import('../src/lib/management-actions');
const {POST}=await import('../src/pages/api/manage');
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'fixture','Örnek',1)");
run("INSERT INTO categories(id,name,slug) VALUES(1,'Oyun','oyun')");
for(const [id,status] of [[1,'published'],[2,'published'],[3,'draft']] as const)run("INSERT INTO posts(id,title,slug,content,category_id,author_id,status,search_text,created_at,updated_at) VALUES(?,?,?,?,1,1,?,'oyun',1,1)",id,'Örnek '+id,'fixture-'+id,'<p>İçerik</p>',status);

test('Archive data preserves ordering, empty results and out-of-range semantics',()=>{
 const route=resolvePublicRoute('/haberler');assert.ok(route);
 const model=loadPublicArchive(route);assert.ok(model);
 assert.deepEqual(model.posts.map(p=>p.id),[2,1]);
 assert.deepEqual(renderPublicArchive(model),publicArchive(route));
 assert.equal(loadPublicArchive({...route,page:999}),null);
 const empty=loadPublicArchive({...route,q:'missing'});assert.ok(empty);assert.equal(empty.total,0);assert.deepEqual(empty.posts,[]);
 assert.match(renderPublicArchive(empty).html,/Sonuç bulunamadı/);
});

test('Public loaders keep previews and comment-page visibility separate from data reads',()=>{
 const route=resolvePublicRoute('/fixture-3');assert.ok(route);
 assert.equal(publicRouteVisible(route,false),false);assert.equal(publicRouteVisible(route,true),true);
 assert.equal(publicRouteVisible({...route,page:2},true),false);
 assert.deepEqual(loadHomePosts().map(p=>p.id),[2,1]);
 const post=loadArticlePost('fixture-1');assert.ok(post);
 assert.deepEqual(loadArticleDiscussion(post,1).comments,[]);
 assert.deepEqual(loadArticleDiscussion(post,1).related.map(p=>p.id),[2]);
});

test('Loaders observe immediate CMS changes and preserve member return URLs',()=>{
 const url=new URL('https://arenaturka.com/admin/haberler?durum=draft');
 assert.deepEqual(loadManagementSection('haberler',url).rows.map(p=>p.id),[3]);
 run("UPDATE posts SET status='published' WHERE id=3");
 assert.equal(loadManagementSection('haberler',url).total,0);
 const members=loadManagementSection('uyeler',new URL('https://arenaturka.com/admin/uyeler?q=Örnek&duzenle=1&kaydedildi=1'));
 assert.equal(members.initialMember.id,1);assert.equal(members.memberReturnUrl.search,'?q=%C3%96rnek');
 run("UPDATE posts SET status='draft' WHERE id=3");
});

test('Page and poll pagination redirects precede row and tab reads',()=>{
 const prepare=db.prepare;
 const sql:string[]=[];
 db.prepare=function(query:string){sql.push(query);return prepare.call(this,query);};
 try{
  for(const loader of [loadSayfalar,loadAnketler]){
   sql.length=0;const data=loader(new URLSearchParams('sayfa=999'));
   assert.match(data.redirect,/^\/admin\/(sayfalar|anketler)$/);assert.equal(sql.length,1);assert.match(sql[0],/^SELECT COUNT/);
  }
 }finally{db.prepare=prepare;}
});

const admin:AdminSession={admin_id:1,username:'fixture',csrf:'valid',token_hash:'fixture',expires_at:4102444800};
const submit=(action:string,session:AdminSession|null=admin,csrf='valid',accept='text/html')=>{
 const form=new FormData();form.set('action',action);form.set('csrf',csrf);
 return POST({request:new Request('https://arenaturka.com/api/manage',{method:'POST',headers:{accept},body:form}),locals:{admin:session},redirect:(location,status=302)=>new Response(null,{status,headers:{location}})});
};
test('Every registered management action stays behind session and CSRF validation',async()=>{
 assert.equal(Object.keys(managementActions).length,54);
 for(const action of Object.keys(managementActions)){
  assert.equal((await submit(action,null)).status,403,action);
  const response=await submit(action,admin,'wrong','application/json');assert.equal(response.status,403,action);assert.equal((await response.json()).ok,false);
 }
});

test('Unknown and inherited object names retain the negotiated invalid-action response',async()=>{
 for(const action of ['unknown','constructor','__proto__','toString']){
  const native=await submit(action);assert.equal(native.status,400);assert.equal(await native.text(),'Geçersiz işlem');
  const json=await submit(action,admin,'valid','application/json');assert.equal(json.status,400);assert.equal(json.headers.get('cache-control'),'private, no-store');
  assert.deepEqual(await json.json(),{ok:false,message:'Geçersiz işlem'});
 }
});

test('Missing covers filter shares the same row, count and draft selection scope',()=>{
 run("UPDATE posts SET cover='/media/fixture.png' WHERE id=2");
 const url=new URL('https://arenaturka.com/admin/haberler?kapak=yok&kategori=1&q=oyun');
 const listing=loadManagementSection('haberler',url);
 assert.deepEqual(listing.rows.map(p=>p.id),[1]);
 assert.equal(listing.total,1);
 url.searchParams.set('durum','draft');
 assert.deepEqual(loadManagementSection('haberler',url).draftSelection.map(p=>p.id),[3]);
});

test('Category image uses the media store, updates the public route and guards deletion until removed',async()=>{
 const {digest}=await import('../src/lib/core.mjs');
 const {deleteMedia}=await import('../src/lib/delete-media.mjs');
 const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/WZkAAAAASUVORK5CYII=','base64');
 const url='https://res.cloudinary.com/dr0lghkx2/image/upload/category-fixture.png';
 const mediaId=Number(run("INSERT INTO media(filename,sha256,mime,size,created_at,alt,cloudinary_url) VALUES(?,?,'image/png',?,1,'',?)",'category-fixture.png',digest(bytes),bytes.length,url).lastInsertRowid);
 const form=new FormData();
 for(const [key,value] of Object.entries({action:'save-category',csrf:admin.csrf,id:'1',name:'Oyun',description:'Kategori arşivi'}))form.set(key,value);
 form.set('cover_file',new Blob([Uint8Array.from(bytes)],{type:'image/png'}),'category-fixture.png');
 const submit=()=>POST({request:new Request('https://arenaturka.com/api/manage',{method:'POST',body:form}),locals:{admin},redirect:(location,status=302)=>new Response(null,{status,headers:{location}})});
 const generation=()=>db.prepare('SELECT generation FROM html_invalidation').get().generation;
 assert.equal((await submit()).status,303);
 assert.equal(resolvePublicRoute('/kategori/oyun')?.category?.cover_url,url);
 assert.equal(deleteMedia(mediaId).status,409);
 const before=generation();form.delete('cover_file');form.set('remove_cover','1');
 assert.equal((await submit()).status,303);
 assert.equal(resolvePublicRoute('/kategori/oyun')?.category?.cover_url,null);
 assert.ok(generation()>before);
 assert.equal(deleteMedia(mediaId).deleted,true);
 const previousPreview=process.env.ARENA_LOCAL_PREVIEW,previousSite=process.env.SITE_ENV;
 try{
  process.env.ARENA_LOCAL_PREVIEW='1';process.env.SITE_ENV='staging';
  form.delete('remove_cover');
  form.set('cover_file',new Blob([Uint8Array.from(bytes)],{type:'image/png'}),'local.png');
  assert.equal((await submit()).status,303);
  assert.match(resolvePublicRoute('/kategori/oyun')?.category?.cover_url||'',/^\/media\/[a-f0-9]{24}\.png$/);
 }finally{
  if(previousPreview===undefined)delete process.env.ARENA_LOCAL_PREVIEW;else process.env.ARENA_LOCAL_PREVIEW=previousPreview;
  if(previousSite===undefined)delete process.env.SITE_ENV;else process.env.SITE_ENV=previousSite;
 }
});

test('IGDB category cover suggestions require a unique matching game and reject unrelated image IDs',async()=>{
 const {categoryCoverSuggestions}=await import('../src/lib/category-cover-suggestions');
 run("INSERT INTO games(id,igdb_id,name,url,cover_id,metadata) VALUES(901,901,'Oyun','https://www.igdb.com/games/oyun','coCover',?)",JSON.stringify({screenshots:['scFirst','scOther','scFirst','../../invalid']}));
 run("INSERT INTO game_aliases(game_id,name,normalized,source) VALUES(901,'Oyun','oyun','igdb')");
 assert.deepEqual(categoryCoverSuggestions('Oyun'),['scFirst','scOther','coCover']);
 assert.deepEqual(categoryCoverSuggestions('Eşleşmeyen kategori'),[]);
 const form=new FormData();
 for(const [key,value] of Object.entries({action:'save-category',csrf:admin.csrf,id:'1',name:'Oyun',cover_suggestion:'unrelated'}))form.set(key,value);
 const response=await POST({request:new Request('https://arenaturka.com/api/manage',{method:'POST',body:form}),locals:{admin},redirect:(location,status=302)=>new Response(null,{status,headers:{location}})});
 assert.equal(response.status,409);
 run("INSERT INTO games(id,igdb_id,name,url,cover_id) VALUES(902,902,'Başka Oyun','https://www.igdb.com/games/baska-oyun','coOther')");
 run("INSERT INTO game_aliases(game_id,name,normalized,source) VALUES(902,'Oyun','oyun','igdb')");
 assert.deepEqual(categoryCoverSuggestions('Oyun'),[]);
});
