import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-pages-api-'));process.env.DATA_DIR=dir;
const {POST}=await import('../src/pages/api/manage.ts');
const {one,db}=await import('../src/lib/db.mjs');
const {contentVersion}=await import('../src/lib/content-history.mjs');
async function submit(fields,admin={csrf:'test-csrf',auth_kind:'member',member_id:1,role:'admin'}){
 const data=new FormData();for(const [key,value] of Object.entries({csrf:'test-csrf',...(fields.id?{version:contentVersion('page',Number(fields.id))}:{}),...fields}))data.set(key,String(value));
 return POST({request:new Request('https://arenaturka.com/api/manage',{method:'POST',body:data,headers:{accept:'application/json'}}),locals:{admin},redirect:(location,status)=>new Response(null,{status,headers:{location}})});
}
test('real admin endpoint rejects unauthorized and invalid requests',async()=>{
 assert.equal((await submit({action:'save-page'},null)).status,403);assert.equal((await submit({action:'save-page',csrf:'wrong'})).status,403);
 assert.equal((await submit({action:'save-page',title:'',content:'',status:'published'})).status,400);
});
test('real admin endpoint saves, updates, trashes, restores and permanently deletes pages',async()=>{
 const data={action:'save-page',title:'API sayfası',content:'<p>İçerik</p>',status:'published',menu_order:1,footer_visible:1};
 let response=await submit(data),body=await response.json();assert.equal(response.status,200);assert.equal(body.saved,true);assert.match(body.location,/^\/admin\/sayfalar\/\d+\?kaydedildi=1$/);
 const id=Number(body.location.match(/\/(\d+)\?/)[1]);assert.equal(one('SELECT title FROM pages WHERE id=?',id).title,data.title);
 body=await (await submit({...data,id,title:'Güncellendi',slug:'api-yeni'})).json();assert.equal(body.ok,true);
 const before=one('SELECT * FROM pages WHERE id=?',id),version=contentVersion('page',id);
 assert.equal((await submit({action:'set-page-footer',id,footer_visible:0},null)).status,403);
 assert.equal((await submit({action:'set-page-footer',id,footer_visible:0,csrf:'wrong'})).status,403);
 assert.equal((await submit({action:'set-page-footer',id,footer_visible:'invalid'})).status,400);
 let toggle=await submit({action:'set-page-footer',id,footer_visible:0,return_to:'/admin/sayfalar?durum=published'});
 assert.equal(toggle.status,200);assert.equal((await toggle.json()).location,'/admin/sayfalar?durum=published');
 assert.equal(one('SELECT footer_visible FROM pages WHERE id=?',id).footer_visible,0);
 assert.equal((await submit({action:'set-page-footer',id,footer_visible:1,version})).status,409);
 assert.equal(one('SELECT footer_visible FROM pages WHERE id=?',id).footer_visible,0);
 assert.equal((await submit({action:'set-page-footer',id,footer_visible:1,version:''})).status,409);
 toggle=await submit({action:'set-page-footer',id,footer_visible:1,return_to:'https://example.com/'});
 assert.equal((await toggle.json()).location,'/admin/sayfalar');
 const after=one('SELECT * FROM pages WHERE id=?',id);
 assert.equal(after.footer_visible,1);
 for(const key of ['title','slug','content','status','menu_order','layout'])assert.equal(after[key],before[key]);
 assert.equal((await submit({action:'delete-page',id})).status,400);
 assert.equal((await submit({action:'trash-page',id})).status,200);assert.equal(one('SELECT status FROM pages WHERE id=?',id).status,'trash');
 assert.equal((await submit({action:'set-page-footer',id,footer_visible:0})).status,409);
 assert.equal((await submit({action:'restore-page',id})).status,200);assert.equal(one('SELECT status FROM pages WHERE id=?',id).status,'draft');
 assert.equal((await submit({action:'delete-page',id,confirm:'yes'})).status,409);
 await submit({action:'trash-page',id});assert.equal((await submit({action:'delete-page',id,confirm:'yes'})).status,200);assert.equal(one('SELECT id FROM pages WHERE id=?',id),undefined);
 db.close();rmSync(dir,{recursive:true,force:true});
});
