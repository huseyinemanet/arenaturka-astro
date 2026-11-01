import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-page-order-'));process.env.DATA_DIR=dir;
const {reorderPages,savePage,publishedPages,changePageState,publicFooterPages}=await import('../src/lib/pages.mjs');
const {all,one,db}=await import('../src/lib/db.mjs');
const {POST}=await import('../src/pages/api/manage.ts');
const order=()=>all("SELECT id FROM pages WHERE status!='trash' ORDER BY menu_order,title,id").map(p=>p.id);
const input={title:'Yeni sayfa',slug:'yeni-sayfa',content:'<p>Sayfa içeriği</p>',status:'published',footer_visible:'1'};
async function submit(fields,csrf='test'){
 const form=new FormData();for(const [key,value] of Object.entries({action:'reorder-pages',csrf,...fields}))form.set(key,typeof value==='string'?value:JSON.stringify(value));
 return POST({request:new Request('https://arenaturka.com/api/manage',{method:'POST',body:form,headers:{Accept:'application/json'}}),locals:{admin:{csrf:'test'}},redirect:()=>{throw Error('Unexpected redirect');}});
}
test('reordering persists a complete order and public footer links follow it',async()=>{
 const previous=order(),next=[previous.at(-1),...previous.slice(0,-1)];assert.equal(reorderPages(next,previous).ok,true);assert.deepEqual(order(),next);
 const response=await submit({order:previous,previous:next}),result=await response.json();assert.equal(response.status,200);assert.equal(result.ok,true);
 assert.deepEqual(result.links,publicFooterPages());assert.ok(result.links.some(p=>p.slug==='is-birligi'));
 const {nativePage}=await import('../src/lib/theme.mjs');
 const reverse=[...previous].reverse();assert.equal(reorderPages(reverse,previous).ok,true);
 const html=nativePage('about',[],{content:'test'});let offset=html.indexOf('data-footer-pages');for(const page of publishedPages().filter(p=>p.footer_visible)){const index=html.indexOf('/'+page.slug+'"',offset);assert.ok(index>offset);offset=index;}
});
test('duplicates, missing, unknown, trashed IDs and stale orders cannot partially mutate order',async()=>{
 const before=order();
 for(const invalid of [[],[...before,before[0]],before.slice(1),before.map((id,i)=>i? id:999999),before.map(String)]){assert.ok((await submit({order:invalid,previous:before})).status>=400);assert.deepEqual(order(),before);}
 assert.equal((await submit({order:'not-json',previous:before})).status,400);assert.equal((await submit({order:before,previous:before},'wrong')).status,403);
 assert.equal(reorderPages([...before].reverse(),[...before].reverse()).status,409);assert.deepEqual(order(),before);
 changePageState(before[0],'trash-page');assert.equal(reorderPages(before,before).status,409);changePageState(before[0],'restore-page');
});
test('content saves retain current drag order and newly created pages append at the end',()=>{
 const ids=order();const page=one('SELECT * FROM pages WHERE id=?',ids[0]);savePage({...page,content:'<p>Updated</p>',footer_visible:String(page.footer_visible),menu_order:'0'});assert.deepEqual(order(),ids);
 const newPage=savePage({...input,menu_order:'-100'});assert.ok(newPage.id);assert.equal(order().at(-1),newPage.id);
 db.close();rmSync(dir,{recursive:true,force:true});
});
