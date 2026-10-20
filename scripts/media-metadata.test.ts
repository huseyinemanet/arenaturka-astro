import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
const dir=mkdtempSync(join(tmpdir(),'media-metadata-'));process.env.DATA_DIR=dir;
const legacy=new DatabaseSync(join(dir,'arena.sqlite'));
legacy.exec("CREATE TABLE media(id INTEGER PRIMARY KEY,filename TEXT NOT NULL UNIQUE,original_url TEXT,sha256 TEXT NOT NULL,mime TEXT NOT NULL,size INTEGER NOT NULL,created_at INTEGER NOT NULL,alt TEXT NOT NULL DEFAULT ''); INSERT INTO media VALUES(1,'test.png',NULL,'hash','image/png',128,1,'Eski alt');");legacy.close();
const {db,one}=await import('../src/lib/db.mjs');
const {mediaVersion}=await import('../src/lib/media-history.mjs');
const {POST}=await import('../src/pages/api/manage.ts');
const {GET}=await import('../src/pages/api/media.ts');
const {mediaImagesHtml}=await import('../src/lib/media-picker-model');
const send=(values={},csrf='valid',admin=true)=>{
 const form=new FormData();for(const [k,v] of Object.entries({action:'save-media',id:'1',version:mediaVersion(1),title:'Test başlığı',alt:'Yeni alt',caption:'Görselin altyazısı',description:'Kaynak notu',csrf,...values}))form.set(k,String(v));
 return POST({request:new Request('https://arenaturka.com/api/manage',{method:'POST',body:form,headers:{Accept:'application/json'}}),locals:{admin:admin?{admin_id:1,username:'fixture',token_hash:'fixture',expires_at:4102444800,csrf:'valid'}:null},redirect:(url,status)=>new Response(null,{status,headers:{location:url}})});
};
test('Existing media migrates; authorized saves round trip into search and editor HTML',async()=>{
 assert.equal(one('SELECT * FROM media WHERE id=1').alt,'Eski alt');assert.equal(one('SELECT * FROM media WHERE id=1').caption,'');
 assert.equal((await send({},'wrong')).status,403);assert.equal((await send({},'valid',false)).status,403);
 const response=await send();const result=await response.json();assert.equal(result.ok,true);assert.equal(result.location,'/admin/medya/1?kaydedildi=1');
 const row=one('SELECT * FROM media WHERE id=1');assert.equal(row.filename,'test.png');assert.equal(row.alt,'Yeni alt');assert.equal(row.description,'Kaynak notu');
 for(const q of ['Test başlığı','Görselin altyazısı']){
  const data=await GET({url:new URL('https://arenaturka.com/api/media?q='+encodeURIComponent(q)),locals:{admin:{}}}).json();assert.equal(data.total,1);assert.equal(data.items[0].caption,'Görselin altyazısı');
 }
 const html=mediaImagesHtml([{id:1,name:'test.png',alt:'<alt>',caption:'<script>alert(1)</script>',url:'/media/test.png',thumbnail:''}]);
 assert.match(html,/<figure><img/);assert.match(html,/alt="&lt;alt&gt;"/);assert.match(html,/<figcaption>&lt;script&gt;/);assert(!html.includes('<script>'));
 const {cleanHtml}=await import('../src/lib/core.mjs');assert.match(cleanHtml(html),/<figcaption>/);
});
test('Validation is atomic; missing IDs are rejected and optional fields can be cleared',async()=>{
 const before=one('SELECT * FROM media WHERE id=1');
 const invalid=await send({alt:'x'.repeat(301),caption:'Do not persist'});assert.equal(invalid.status,400);assert((await invalid.json()).errors.alt);assert.deepEqual(one('SELECT * FROM media WHERE id=1'),before);
 assert.equal((await send({id:'999'})).status,404);assert.equal((await send({id:'1.5'})).status,400);
 assert.equal((await send({title:'',alt:'',caption:'',description:''})).status,202);
 assert.equal(one('SELECT * FROM media WHERE id=1').alt,'');assert.equal(one('SELECT * FROM media WHERE id=1').caption,'');
});
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
