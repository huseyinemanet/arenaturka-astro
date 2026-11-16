import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const dir=mkdtempSync(join(tmpdir(),'arena-cheats-archive-'));process.env.DATA_DIR=dir;
const {db,run}=await import('../src/lib/db.mjs');
const {resolvePublicRoute,loadPublicArchive}=await import('../src/lib/public-routes.mjs');

run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'writer','Writer',1)");
run("INSERT INTO categories(id,name,slug) VALUES(1,'Oyun Haberleri','oyun-haberleri'),(2,'Oyun Hileleri','oyun-hileleri')");
run("INSERT INTO posts(id,title,slug,content,category_id,author_id,status,created_at,updated_at,search_text) VALUES(1,'Anti hile haberi','anti-hile-haberi','Body',1,1,'published',2,2,'anti hile haberi'),(2,'GTA hileleri','gta-hileleri','Body',2,1,'published',1,1,'gta hileleri')");

test('/hileler lists the editorial category instead of every article mentioning hile',()=>{
 const route=resolvePublicRoute('/hileler');
 assert.equal(route.base,'/hileler');
 assert.equal(route.q,'');
 assert.equal(route.category.id,2);
 const archive=loadPublicArchive(route);
 assert.equal(archive.total,1);
 assert.deepEqual(archive.posts.map(post=>post.id),[2]);
});

test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
