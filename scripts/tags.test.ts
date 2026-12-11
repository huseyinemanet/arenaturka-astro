import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-tags-'));process.env.DATA_DIR=dir;
const {db,one,run}=await import('../src/lib/db.mjs');
const {saveTag,deleteTags,parsePostTags}=await import('../src/lib/tags.mjs');
const {POST}=await import('../src/pages/api/manage');
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
const {contentVersion}=await import('../src/lib/content-history.mjs');
const post=async(fields:Record<string,string|string[]>,admin:any={auth_kind:'member',member_id:1,role:'admin',csrf:'valid'})=>{const data=new FormData();for(const [key,value]of Object.entries({...((fields.action==='save-post'&&fields.id)?{version:String(contentVersion('post',Number(fields.id)))}:{}),...fields}))for(const entry of Array.isArray(value)?value:[value])data.append(key,entry);return POST({request:new Request('https://arenaturka.com/api/manage',{method:'POST',body:data,headers:{Accept:'application/json'}}),locals:{admin},redirect:(location:string,status:number)=>new Response(null,{status,headers:{location}})} as any);};
test('Tags validate Turkish names, slug conflicts, reserved routes and edit preservation',()=>{
 const saved=saveTag({name:'#İş Dünyası',description:'Açıklama'});assert.ok(saved.id);
 const tag=one('SELECT * FROM tags WHERE id=?',saved.id);assert.equal(tag.normalized,'is-dunyasi');assert.equal(tag.description,'Açıklama');
 assert.equal(saveTag({name:'İş Dünyası'}).status,409);
 assert.equal(saveTag({name:'Başka',normalized:'is-dunyasi'}).status,409);
 for(const input of [{name:''},{name:'A,B'},{name:'A',normalized:'a/b'},{name:'A',normalized:'arama'},{name:'A',description:'x'.repeat(601)}])assert.ok(saveTag(input).error);
 assert.equal(saveTag({id:saved.id,name:'Yeni ad',normalized:tag.normalized,description:'Yeni açıklama'}).id,saved.id);
 assert.equal(one('SELECT normalized FROM tags WHERE id=?',saved.id).normalized,'is-dunyasi');
 assert.equal(saveTag({id:999,name:'Yok'}).status,404);
});
test('Tag endpoints reject unauthenticated, invalid CSRF and unconfirmed deletions',async()=>{
 for(const action of ['save-tag','delete-tag','delete-tags']){
  assert.equal((await post({action,csrf:'valid',name:'A'},null)).status,403);
  assert.equal((await post({action,csrf:'wrong',name:'A'})).status,403);
 }
 assert.equal((await post({action:'delete-tags',csrf:'valid',ids:['1']})).status,400);
 assert.equal(deleteTags([]).status,400);assert.equal(deleteTags([-1]).status,400);
});
test('Article save assigns tags transactionally, reuses names and supports removal',async()=>{
 run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'one','Bir',1)");
 run("INSERT INTO categories(id,name,slug) VALUES(1,'Haber','haber')");
 const base={action:'save-post',csrf:'valid',title:'Deneme',slug:'deneme',content:'<p>İçerik</p>',category_id:'1',author_id:'1',status:'draft'};
 let response=await post({...base,tags:'Minecraft, #minecraft, VALORANT'});assert.equal(response.status,200);
 const id=one("SELECT id FROM posts WHERE slug='deneme'").id;
 assert.equal(one('SELECT COUNT(*) n FROM post_tags WHERE post_id=?',id).n,2);
 assert.equal(parsePostTags('minecraft').tags[0].id,one("SELECT id FROM tags WHERE name='Minecraft'").id);
 response=await post({...base,id:String(id),tags:'x'.repeat(121)});assert.equal(response.status,400);assert.equal(one('SELECT COUNT(*) n FROM post_tags WHERE post_id=?',id).n,2);
 await post({...base,id:String(id)});assert.equal(one('SELECT COUNT(*) n FROM post_tags WHERE post_id=?',id).n,2);
 await post({...base,id:String(id),tags:''});assert.equal(one('SELECT COUNT(*) n FROM post_tags WHERE post_id=?',id).n,0);
});
test('Bulk deletion removes source relationships, preserves content and rolls back failures',async()=>{
 const id=one("SELECT id FROM tags WHERE name='Minecraft'").id,other=one("SELECT id FROM tags WHERE name='VALORANT'").id;
 run('INSERT INTO post_tags VALUES(1,?)',id);run('INSERT INTO source_hashtag_relations VALUES(1,?,100,1)',id);
 assert.equal(deleteTags([id,99999]).status,409);assert.ok(one('SELECT id FROM tags WHERE id=?',id));
 db.exec("CREATE TRIGGER reject_tag BEFORE DELETE ON tags BEGIN SELECT RAISE(ABORT,'test'); END");
 try{assert.throws(()=>deleteTags([id]));assert.equal(one('SELECT COUNT(*) n FROM post_tags').n,1);assert.equal(one('SELECT COUNT(*) n FROM source_hashtag_relations').n,1);}finally{db.exec('DROP TRIGGER reject_tag');}
 const response=await post({action:'delete-tags',csrf:'valid',confirm:'yes',ids:[String(id),String(other)]});assert.equal(response.status,200);
 assert.equal(one('SELECT COUNT(*) n FROM posts').n,1);assert.equal(one('SELECT COUNT(*) n FROM post_tags').n,0);assert.equal(one('SELECT COUNT(*) n FROM source_hashtag_relations').n,0);assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
});

test('Picker search is private, bounded, Turkish-aware and returns exact matches outside the first page',async()=>{
 const {GET}=await import('../src/pages/api/tags');
 assert.equal(GET({url:new URL('https://test/api/tags'),locals:{}}).status,401);
 run("INSERT INTO tags(id,name,normalized,letter,source_usage_count,created_at) VALUES(90000,'#Çığ Öyküsü','cig-oykusu','c',0,1)");
 for(let i=0;i<25;i++)run('INSERT INTO tags(name,normalized,letter,source_usage_count,created_at) VALUES(?,?,?,0,1)','Çığ Öyküsü '+i,'cig-oykusu-'+i,'c');
 const response=GET({url:new URL('https://test/api/tags?q=%23%C3%87I%C4%9E%20%C3%96YK%C3%9CS%C3%9C'),locals:{admin:{}}});
 assert.equal(response.headers.get('cache-control'),'private, no-store');
 const data=await response.json();assert.equal(data.items.length,20);assert.equal(data.total,26);assert.equal(data.exact.id,90000);
 assert.deepEqual(Object.keys(data.items[0]).sort(),['id','name','normalized']);
 const literal=await GET({url:new URL('https://test/api/tags?q=%25'),locals:{admin:{}}}).json();assert.equal(literal.total,0);
});
test('Picker saves existing IDs and pending names together, reuses imported names and rejects stale selections',async()=>{
 const fields={action:'save-post',csrf:'valid',id:'1',title:'Picker test',slug:'deneme',content:'<p>Picker content</p>',category_id:'1',author_id:'1',status:'draft',tag_picker:'1'};
 let response=await post({...fields,tag_ids:['90000'],new_tags:['Yeni oyun','Çığ Öyküsü']});assert.equal(response.status,200);
 assert.equal(one('SELECT COUNT(*) n FROM post_tags WHERE post_id=1').n,2);
 assert.equal(one("SELECT COUNT(*) n FROM tags WHERE normalized='cig-oykusu'").n,1);
 for(const tag_ids of [['999999'],['0'],['-2'],['NaN']]){response=await post({...fields,title:'Invalid replacement',tag_ids});assert.ok(response.status>=400);assert.equal(one('SELECT title FROM posts WHERE id=1').title,'Picker test');assert.equal(one('SELECT COUNT(*) n FROM post_tags WHERE post_id=1').n,2);}
 response=await post({...fields,new_tags:['invalid,comma']});assert.equal(response.status,400);
 response=await post({...fields,new_tags:Array.from({length:51},(_,i)=>'tag'+i)});assert.equal(response.status,400);
 response=await post(fields);assert.equal(response.status,200);assert.equal(one('SELECT COUNT(*) n FROM post_tags WHERE post_id=1').n,0);
});
test('Pending picker tags never silently attach to a different name with the same generated slug',async()=>{
 const {parseTagSelection}=await import('../src/lib/tags.mjs');
 saveTag({name:'C',normalized:'c'});
 const data=new FormData();data.append('new_tags','C++');assert.equal(parseTagSelection(data).status,409);
 const pair=new FormData();pair.append('new_tags','Unique++');pair.append('new_tags','Unique#');assert.equal(parseTagSelection(pair).status,409);
});
