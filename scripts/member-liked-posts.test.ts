import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-liked-list-'));process.env.DATA_DIR=dir;
const {db,run}=await import('../src/lib/db.mjs');
const {memberLikedPosts}=await import('../src/lib/member-liked-posts');
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'a','A',1),(2,'b','B',1)");run("INSERT INTO categories VALUES(1,'Test','','test')");
for(let id=1;id<=13;id++){run("INSERT INTO posts(id,title,slug,content,category_id,author_id,created_at,updated_at,status) VALUES(?,?,?,'Body',1,1,1,1,?)",id,'Post '+id,'post-'+id,id===13?'draft':'published');run("INSERT INTO post_likes VALUES(?,'member:1',1,?)",id,id);}
run("INSERT INTO post_likes VALUES(1,'member:2',2,20)");
test('liked list is private by member, published only, newest first and paginated',()=>{
 const first=memberLikedPosts(1);assert.equal(first.total,12);assert.equal(first.posts.length,10);assert.equal(first.posts[0].id,12);
 assert.deepEqual(memberLikedPosts(1,2).posts.map(p=>p.id),[2,1]);assert.equal(memberLikedPosts(1,999).page,2);assert.equal(memberLikedPosts(1,NaN).page,1);
 assert.deepEqual(memberLikedPosts(2).posts.map(p=>p.id),[1]);assert.equal(memberLikedPosts(999).total,0);
 run("DELETE FROM post_likes WHERE post_id=12 AND member_id=1");assert.equal(memberLikedPosts(1).total,11);assert.equal(memberLikedPosts(1).posts[0].id,11);
});
