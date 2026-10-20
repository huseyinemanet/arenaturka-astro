import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseDocument} from 'htmlparser2';
import {findAll,textContent} from 'domutils';
const dir=mkdtempSync(join(tmpdir(),'arena-public-time-'));process.env.DATA_DIR=dir;
const {db,run,one,postSelect}=await import('../src/lib/db.mjs');
const {nativeRows,nativePage,nativeComments}=await import('../src/lib/theme.mjs');
const {structuredData}=await import('../src/lib/seo.mjs');
const {relativeTime,absoluteTime}=await import('../src/lib/relative-time.mjs');
const stamp=Math.floor(Date.now()/1000)-7200;
run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'test','Yazar',1)");
run("INSERT INTO categories VALUES(1,'Test','','test')");
run("INSERT INTO posts(id,title,slug,content,category_id,author_id,created_at,updated_at) VALUES(1,'Haber','haber','<p>İçerik</p>',1,1,?,?)",stamp,stamp+60);
const post=one(postSelect+' WHERE p.id=1');
function checkTimes(html){
 const times=findAll(n=>n.name==='time',parseDocument(html).children);
 assert(times.length>0);
 for(const node of times){
  assert('data-relative-time' in node.attribs);
  assert.equal(node.attribs.datetime,new Date(stamp*1000).toISOString());
  assert.equal(node.attribs.title,absoluteTime(stamp));
  assert.equal(textContent(node),relativeTime(stamp));
 }
}
test('Article dates and dynamically loaded news rows preserve ISO and exact tooltips in every viewport',()=>{
 for(const variant of ['desktop','tablet','mobile']) checkTimes(nativeRows([post],variant));
 checkTimes(nativePage('detail',[],{post,comments:[],related:[post,post,post]}));
});
test('Public source and guest comment dates share relative display and exact timestamps',()=>{
 checkTimes(nativeComments({...post,comment_count:2},[{id:1,origin:'source',author_id:1,author_name:'Kaynak',content:'<p>Yorum</p>',created_at:stamp},{id:-1,origin:'guest',author_name:'Ziyaretçi',content:'<p>Yanıt</p>',created_at:stamp}]));
});
test('Visible relative dates leave structured publication and modification times exact',()=>{
 const article=structuredData('/haber','Haber','İçerik').find(s=>s['@type']==='BlogPosting');
 assert.equal(article.datePublished,new Date(stamp*1000).toISOString());
 assert.equal(article.dateModified,new Date((stamp+60)*1000).toISOString());
});
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
