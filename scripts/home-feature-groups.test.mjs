import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),'arena-home-groups-'));
const {run}=await import('../src/lib/db.mjs');
const {loadHomeFeatureGroups,loadHomePosts}=await import('../src/lib/public-page-data.ts');
run("INSERT INTO members(id,login,display_name,email,registered_at) VALUES(1,'a','A','a@example.test',1)");
const categories=[[1,'Oyun Haberleri'],[2,'Donanım'],[3,'Otomobil Haberleri'],[4,'Dizi ve Film Haberleri']];
for(const [id,name] of categories)run("INSERT INTO categories(id,name,description,slug) VALUES(?,?,'',?)",id,name,'k'+id);
let post=0;
const add=(category,count)=>{for(let i=0;i<count;i++){post++;run("INSERT INTO posts(id,title,slug,content,excerpt,category_id,author_id,created_at,updated_at,status) VALUES(?,?,?,'<p>x</p>','x',?,1,?,?,'published')",post,'Haber '+post,'haber-'+post,category,1700000000+post,1700000000+post);}};
add(1,6);add(2,6);add(3,4);add(4,5);
test('home carousel groups hold exactly five posts and skip sections that cannot fill the grid',()=>{
 const latest=loadHomePosts().slice(0,5);
 const groups=loadHomeFeatureGroups(latest);
 assert.deepEqual(groups.map(g=>g.key),['son','teknoloji','eglence'],'games need linked posts and automobile has only four');
 for(const group of groups)assert.equal(group.posts.length,5);
 assert.equal(groups[0].title,'Son Haberler');
 assert.equal(groups[1].title,'Teknoloji');
});
test('fewer than five latest posts disable the carousel',()=>{
 assert.deepEqual(loadHomeFeatureGroups([]),[]);
 assert.deepEqual(loadHomeFeatureGroups(loadHomePosts().slice(0,4)),[]);
});
test('a game group appears once five posts are linked to games, ahead of the section groups',()=>{
 run("INSERT INTO games(id,igdb_id,name,url) VALUES(1,1,'Oyun','https://www.igdb.com/games/oyun')");
 for(const id of [1,2,3,4,5])run("INSERT INTO post_games VALUES(?,1,'auto',1,1)",id);
 const groups=loadHomeFeatureGroups(loadHomePosts().slice(0,5));
 assert.deepEqual(groups.map(g=>g.key),['son','oyunlar','teknoloji','eglence']);
});
