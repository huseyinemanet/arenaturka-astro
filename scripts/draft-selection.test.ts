import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-draft-selection-'));process.env.DATA_DIR=dir;
const {db,run}=await import('../src/lib/db.mjs');
const {contentVersion}=await import('../src/lib/content-history.mjs');
const {loadManagementSection}=await import('../src/lib/management-section-data');
test('Cross-page draft selection is bounded, filtered and captures each content version',()=>{
 try{
  run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'test','Test',1)");
  run("INSERT INTO categories(id,name,slug) VALUES(1,'One','one'),(2,'Two','two')");
  for(let id=1;id<=105;id++)run("INSERT INTO posts(id,title,slug,content,category_id,author_id,status,created_at,updated_at,search_text) VALUES(?,?,?,?,?,1,'draft',?,1,?)",id,'Test '+id,'test-'+id,'<p>Test</p>',id===1?2:1,id,id===1?'specific':'test');
  run("INSERT INTO posts(id,title,slug,content,category_id,author_id,status,created_at,updated_at,search_text) VALUES(106,'Published','published','Text',1,1,'published',106,1,'test')");
  const load=(query:string)=>loadManagementSection('haberler',new URL('http://localhost/admin/haberler?'+query));
  const data=load('durum=draft');assert.equal(data.total,105);assert.equal(data.draftSelection.length,100);assert(data.rows.length<100);
  assert.equal(data.draftSelection[0].id,105);assert(data.draftSelection.every(entry=>entry.version===contentVersion('post',entry.id)));
  assert.deepEqual(load('durum=draft&kategori=2').draftSelection.map(e=>e.id),[1]);
  assert.deepEqual(load('durum=draft&q=specific').draftSelection.map(e=>e.id),[1]);
  assert.deepEqual(load('durum=published').draftSelection,[]);
 }finally{db.close();rmSync(dir,{recursive:true,force:true});}
});
