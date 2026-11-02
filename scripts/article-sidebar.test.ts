import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-sidebar-'));process.env.DATA_DIR=dir;
const {db,run}=await import('../src/lib/db.mjs');
const {loadArticlePost}=await import('../src/lib/public-page-data');
const {loadArticleSidebar}=await import('../src/lib/article-sidebar');
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'fixture','Fixture',1)");
run("INSERT INTO categories(id,name,slug) VALUES(1,'Teknoloji','teknoloji'),(2,'Dizi','dizi')");
for(const [id,title,category,status] of [[1,'Windows yenilikleri',1,'published'],[2,'Eski Windows haberi',1,'published'],[3,'PC haberi',1,'published'],[4,'Güncel teknoloji',1,'published'],[5,'Windows taslağı',1,'draft'],[6,'Lanterns',2,'published'],[7,'Windows ve NVIDIA',1,'published'],[8,'Diğer haber',2,'published']] as const)
 run('INSERT INTO posts(id,title,slug,content,category_id,author_id,status,created_at,updated_at) VALUES(?,?,?,?,?,1,?,?,?)',id,title,'sidebar-'+id,'<p>Haber</p>',category,status,id,id);
for(const [id,name] of [[1,'Windows'],[2,'PC'],[3,'NVIDIA'],[4,'Lanterns']] as const)
 run('INSERT INTO tags(id,name,normalized,letter,source_usage_count,created_at) VALUES(?,?,?,?,0,1)',id,name,name.toLowerCase(),name[0]);
run('INSERT INTO post_tags(post_id,tag_id) VALUES(1,1),(1,2),(2,1),(3,2),(5,1),(7,1),(7,3),(6,4)');
test('Specific topic outranks newer generic matches; all slots are unique and public',()=>{
 const data=loadArticleSidebar(loadArticlePost('sidebar-1')!);
 assert.equal(data.topic?.name,'Windows');assert.equal(data.topic?.count,3);
 assert.deepEqual(data.related.map(p=>p.id),[7,2,3]);
 const ids=[...data.related,...data.latest].map(p=>p.id);
 assert.equal(new Set(ids).size,ids.length);assert.ok(!ids.includes(1)&&!ids.includes(5));
 assert.equal(data.heading,'İlgili gelişmeler');
});
test('Ambiguous subjects and singleton subjects omit the topic card',()=>{
 assert.equal(loadArticleSidebar(loadArticlePost('sidebar-7')!).topic,undefined);
 assert.equal(loadArticleSidebar(loadArticlePost('sidebar-6')!).topic,undefined);
});
test('Untagged articles prefer their category, then use honest general fallback labels',()=>{
 const data=loadArticleSidebar(loadArticlePost('sidebar-4')!);
 assert.deepEqual(data.related.map(p=>p.id),[7,3,2]);
 assert.equal(data.heading,'Teknoloji gündemi');
 assert.equal(loadArticleSidebar(loadArticlePost('sidebar-8')!).heading,'Keşfetmeye devam et');
});
test('Latest discovery shows five additional unique published stories when available',()=>{
 db.exec('SAVEPOINT sidebar_latest');
 try{
  for(let id=20;id<25;id++)run("INSERT INTO posts(id,title,slug,content,category_id,author_id,status,created_at,updated_at) VALUES(?,?,?,'',2,1,'published',?,?)",id,'Yeni haber '+id,'sidebar-'+id,id,id);
  const data=loadArticleSidebar(loadArticlePost('sidebar-1')!);
  assert.equal(data.latest.length,5);
  assert.deepEqual(data.latest.map(p=>p.id),[24,23,22,21,20]);
  assert.equal(new Set([...data.related,...data.latest].map(p=>p.id)).size,8);
 }finally{db.exec('ROLLBACK TO sidebar_latest; RELEASE sidebar_latest');}
});
test('Listing sidebars use scoped public topics and exclude the active archive from discovery',async()=>{
 const {loadListingSidebar}=await import('../src/lib/article-sidebar');
 const tag=loadListingSidebar({tagId:1});
 assert.deepEqual(tag.topics?.items.map(t=>[t.name,t.count]),[['NVIDIA',1],['PC',1]]);
 assert.ok(tag.latest.every(p=>![1,2,5,7].includes(p.id)));
 const home=loadListingSidebar({excludeIds:[1,2,3]});
 assert.ok(home.latest.every(p=>![1,2,3,5].includes(p.id)));
 assert.equal(home.topics?.items.find(t=>t.name==='Windows')?.count,3);
 const author=loadListingSidebar({authorId:1});
 assert.equal(author.latest.length,0);assert.equal(author.topics?.heading,'Yazarın konuları');
 const empty=loadListingSidebar({tagId:999});assert.deepEqual(empty.topics?.items,[]);
});
