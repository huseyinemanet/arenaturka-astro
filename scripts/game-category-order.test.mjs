import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-game-order-'));process.env.DATA_DIR=dir;
const {db,run,all}=await import('../src/lib/db.mjs');
for(let id=1;id<=10;id++)run('INSERT INTO categories(id,name,slug) VALUES(?,?,?)',id,id===1?'Alpha & Games':'Game '+String(id).padStart(2,'0'),'game-'+id);
run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'author','Author',1)");
run("INSERT INTO posts(id,title,slug,content,category_id,author_id,status,created_at,updated_at,cover) VALUES(1,'Published','published','<p>Content</p>',10,1,'published',1,1,'https://example.com/published.webp')");
run("INSERT INTO posts(id,title,slug,content,category_id,author_id,status,created_at,updated_at,cover) VALUES(2,'Draft','draft','<p>Draft</p>',10,1,'draft',2,2,'https://example.com/draft.webp')");
const {gameData}=await import('../src/lib/theme.mjs');
const {categoryOrder,reorderCategories}=await import('../src/lib/category-order.mjs');
const titles=detail=>gameData(detail).map(c=>c.title);
test('home and article game lists use the saved category order with existing 8/6 limits',()=>{
 const previous=categoryOrder(),next=[...previous].reverse();assert.equal(reorderCategories(next,previous).ok,true);
 const expected=next.map(id=>id===1?'Alpha &amp; Games':'Game '+String(id).padStart(2,'0'));
 assert.deepEqual(titles(false),expected.slice(0,8));assert.deepEqual(titles(true),expected.slice(0,6));
 assert.equal(gameData()[0].description,'1 haber');assert.equal(gameData()[0].cover,'https://example.com/published.webp');assert.ok(!gameData().some(c=>c.cover.includes('draft')));
 assert.equal(gameData()[1].cover,'/tema/assets/6bdcba94dbe4f7df.png');
});
test('reordering updates both lists immediately and category removal cannot leave stale entries',()=>{
 const previous=categoryOrder(),next=[previous.at(-1),...previous.slice(0,-1)];assert.equal(reorderCategories(next,previous).ok,true);
 assert.equal(gameData()[0].title,'Alpha &amp; Games');assert.equal(gameData(true)[0].title,'Alpha &amp; Games');
 run('DELETE FROM categories WHERE id=2');assert.equal(gameData().length,8);assert.equal(gameData(true).length,6);assert.ok(!gameData().some(c=>c.title==='Game 02'));
});
test('lists gracefully render fewer categories and an empty category set',()=>{
 run('DELETE FROM posts');run('DELETE FROM categories WHERE id>3');assert.equal(gameData().length,2);assert.equal(gameData(true).length,2);
 run('DELETE FROM categories');assert.deepEqual(gameData(),[]);assert.deepEqual(gameData(true),[]);db.close();rmSync(dir,{recursive:true,force:true});
});
