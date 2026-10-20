import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseDocument} from 'htmlparser2';
import {findAll} from 'domutils';
const dir=mkdtempSync(join(tmpdir(),'arena-archive-settings-'));process.env.DATA_DIR=dir;
const {db,run}=await import('../src/lib/db.mjs');
const {saveSettings,siteSetting}=await import('../src/lib/site-settings.mjs');
const {resolvePublicRoute,publicArchive}=await import('../src/lib/public-routes.mjs');
run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'writer','Writer',1)");run("INSERT INTO categories VALUES(1,'Z category','','test'),(2,'A category','','other')");
run("INSERT INTO tags(id,name,normalized,letter,source_usage_count,created_at) VALUES(1,'Test','test','t',12,1)");
for(let id=1;id<=12;id++){run("INSERT INTO posts(id,title,slug,content,category_id,author_id,created_at,updated_at,search_text) VALUES(?,?,?,'Body',1,1,?,1,'searchterm')",id,'Post '+id,'post-'+id,id);run('INSERT INTO post_tags VALUES(?,1)',id);}
const postLinks=html=>[...new Set(findAll(n=>n.name==='a'&&/^https:\/\/arenaturka.com\/post-\d+$/.test(n.attribs.href||''),findAll(n=>n.name==='article'&&n.attribs.class?.split(' ').includes('at-s180sz'),parseDocument(html).children)).map(n=>n.attribs.href))];
test('Archive size drives queries and pagination consistently for all public article lists',()=>{
 saveSettings({archive_page_size:'5'});
 for(const path of ['/haberler','/kategori/z-category','/konu-etiketleri/test','/profil/writer','/arama/searchterm']){
  const first=publicArchive(resolvePublicRoute(path)),second=publicArchive(resolvePublicRoute(path+'/sayfa/2')),third=publicArchive(resolvePublicRoute(path+'/sayfa/3'));
  assert.equal(first.total,12);const a=postLinks(first.html),b=postLinks(second.html),c=postLinks(third.html);assert.equal(a.length,5,path);assert.equal(b.length,5,path);assert.equal(c.length,2,path);assert.equal(new Set([...a,...b,...c]).size,12,path);assert.equal(publicArchive(resolvePublicRoute(path+'/sayfa/4')),null);
 }
 saveSettings({archive_page_size:'20'});assert.equal(postLinks(publicArchive(resolvePublicRoute('/haberler')).html).length,12);assert.equal(publicArchive(resolvePublicRoute('/haberler/sayfa/2')),null);
});
test('Default category starts at the current editor choice and remains stable when explicitly saved',()=>{
 assert.equal(siteSetting('default_category_id'),'2');saveSettings({default_category_id:'1'});assert.equal(siteSetting('default_category_id'),'1');run("UPDATE categories SET name='Another first' WHERE id=2");assert.equal(siteSetting('default_category_id'),'1');
});
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
