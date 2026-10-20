import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-category-order-'));process.env.DATA_DIR=dir;
const {db,run,all,one}=await import('../src/lib/db.mjs');
for(const [id,name] of [[1,'Beta'],[2,'Alpha'],[3,'Gamma']])run('INSERT INTO categories(id,name,slug) VALUES(?,?,?)',id,name,name.toLowerCase());
const {categoryOrder,reorderCategories,ensureCategoryOrder}=await import('../src/lib/category-order.mjs');
const {POST}=await import('../src/pages/api/manage.ts');
async function submit(fields,admin={csrf:'test'}){
 const data=new FormData();for(const [key,value] of Object.entries({action:'reorder-categories',csrf:'test',...fields}))data.set(key,typeof value==='string'?value:JSON.stringify(value));
 return POST({request:new Request('https://arenaturka.com/api/manage',{method:'POST',body:data,headers:{Accept:'application/json'}}),locals:{admin},redirect:(location,status)=>new Response(null,{status,headers:{location}})});
}
test('initial category order matches alphabetical list, then survives restart and name changes',()=>{
 assert.deepEqual(categoryOrder(),[2,1,3]);assert.equal(reorderCategories([3,2,1],[2,1,3]).ok,true);
 run("UPDATE categories SET name='AAA' WHERE id=1");ensureCategoryOrder();assert.deepEqual(categoryOrder(),[3,2,1]);
 assert.equal(one('SELECT description FROM categories WHERE id=1').description,'');
});
test('malformed, duplicate, missing and unknown IDs cannot partly alter category order',async()=>{
 const before=categoryOrder();
 for(const order of [[],[3,2,2],[3,2],[3,2,999],['3','2','1']]){assert.equal((await submit({order,previous:before})).status,400);assert.deepEqual(categoryOrder(),before);}
 assert.equal((await submit({order:'bad json',previous:before})).status,400);
 assert.equal((await submit({order:before,previous:before},null)).status,403);
 assert.equal((await submit({order:before,previous:before,csrf:'wrong'})).status,403);
 assert.equal(reorderCategories([1,2,3],[1,2,3]).status,409);assert.deepEqual(categoryOrder(),before);
});
test('real endpoint saves category order, creates at the end, and rejects stale lists',async()=>{
 const before=categoryOrder(),next=[...before].reverse();const response=await submit({order:next,previous:before});assert.equal(response.status,200);assert.equal((await response.json()).ok,true);assert.deepEqual(categoryOrder(),next);
 const saved=await submit({action:'save-category',name:'A new category',description:'Description'});assert.equal(saved.status,200);const added=one("SELECT id FROM categories WHERE slug='a-new-category'");assert.equal(categoryOrder().at(-1),added.id);
 assert.equal(reorderCategories(before,next).status,409);assert.equal(one('SELECT description FROM categories WHERE id=?',added.id).description,'Description');
 run('DELETE FROM categories WHERE id=?',added.id);assert.equal(one('SELECT category_id FROM category_order WHERE category_id=?',added.id),undefined);
 assert.deepEqual(categoryOrder(),next);db.close();rmSync(dir,{recursive:true,force:true});
});
