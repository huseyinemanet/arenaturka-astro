import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseDocument} from 'htmlparser2';
import {findAll,textContent} from 'domutils';
const dir=mkdtempSync(join(tmpdir(),'arena-empty-'));process.env.DATA_DIR=dir;
const {db,run}=await import('../src/lib/db.mjs');
const {resolvePublicRoute,publicArchive}=await import('../src/lib/public-routes.mjs');
const {nativePage,nativeComments}=await import('../src/lib/theme.mjs');
const {renderEmptyState}=await import('../src/components/SharedEmpty.tsx');
const empty=html=>findAll(n=>{
 if(n.attribs?.['data-slot']!=='empty')return false;
 for(let p=n.parent;p;p=p.parent)if(p.name==='template')return false;
 return true;
},parseDocument(html).children);
run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'writer','Writer',1)");
run("INSERT INTO categories VALUES(1,'Empty category','','empty-category')");
run("INSERT INTO tags(id,name,normalized,letter,source_usage_count,created_at) VALUES(1,'Empty tag','empty-tag','e',0,1)");
test('Empty public archives and search render one shared Empty while retaining filters and recovery links',()=>{
 for(const path of ['/haberler','/arama/zzempty','/kategori/empty-category','/konu-etiketleri/empty-tag','/profil/writer']){
  const result=publicArchive(resolvePublicRoute(path));assert.equal(result.total,0);assert.equal(empty(result.html).length,1,path);
  assert.match(textContent(empty(result.html)[0]),/Henüz haber yok|Sonuç bulunamadı/);
 }
 const search=publicArchive(resolvePublicRoute('/arama/zzempty')).html;
 assert.match(search,/name="q"[^>]*value="zzempty"/);assert.match(search,/Tüm haberleri gör/);
 run("INSERT INTO posts(id,title,slug,content,category_id,author_id,status,created_at,updated_at) VALUES(1,'Visible story','visible-story','<p>Body</p>',1,1,'published',1,1)");
 assert.equal(empty(publicArchive(resolvePublicRoute('/haberler')).html).length,0);
 assert.equal(empty(publicArchive(resolvePublicRoute('/kategori/empty-category')).html).length,0);
});
test('Tag search and letters expose a recoverable empty result and filled directories do not',()=>{
 for(const path of ['/konu-etiketleri/arama/zzempty','/konu-etiketleri/harf/z']){
  const result=publicArchive(resolvePublicRoute(path));assert.equal(result.total,0);assert.equal(empty(result.html).length,1);assert.match(result.html,/Filtreleri temizle/);
 }
 assert.equal(empty(publicArchive(resolvePublicRoute('/konu-etiketleri')).html).length,0);
});
test('Empty comments retain their form and home retains one Empty without a hydration script',()=>{
 const comments=nativeComments({id:1,slug:'visible-story',comment_count:0,comments_open:1},[]);
 assert.equal(empty(comments).length,1);assert.match(comments,/public-comment-form/);assert.match(comments,/İlk yorum senden gelsin/);
 assert.equal(empty(nativePage('home',[],{more:true})).length,1);
 assert.doesNotMatch(nativePage('home',[],{more:true}),/arena-load-more/);
 const html=renderEmptyState({title:'<script>bad</script>',description:'<img src=x onerror=bad>',id:'empty-title',href:'/haberler',action:'Haberler'});
 assert.doesNotMatch(html,/<script>|<img/);assert.match(html,/id="empty-title"/);assert.match(html,/href="\/haberler"/);assert.equal(empty(html).length,1);
});
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
