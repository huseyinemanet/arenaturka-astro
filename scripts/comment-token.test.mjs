import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseDocument} from 'htmlparser2';
import {findOne} from 'domutils';
import {astroRenderer} from './helpers/render-astro.mjs';
const dir=mkdtempSync(join(tmpdir(),'arena-private-comments-'));process.env.DATA_DIR=dir;
const {db,run,one,postSelect}=await import('../src/lib/db.mjs');
const {GET}=await import('../src/pages/tema-servis/comment-token.ts');
const {validCommentToken}=await import('../src/lib/guest-comments.mjs');
const renderer=await astroRenderer();
after(async()=>{await renderer.close();db.close();rmSync(dir,{recursive:true,force:true});});
run("INSERT INTO members(id,login,display_name,email,registered_at) VALUES(1,'author','Author','author@example.test',1)");
run("INSERT INTO categories VALUES(1,'Test','','test')");
run("INSERT INTO posts(id,title,slug,content,category_id,author_id,created_at,updated_at,status) VALUES(1,'Test','test','Body',1,1,1,1,'published'),(2,'Draft','draft','Draft private body',1,1,1,1,'draft')");
const get=(id,member=null)=>GET({url:new URL('https://arenaturka.com/tema-servis/comment-token?post_id='+id),locals:{member}});
test('private comment tokens respect publication and comment availability',async()=>{
 const response=get('1');assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'private, no-store');assert(validCommentToken((await response.json()).token,1));
 for(const id of ['2','999','bad','0','1.5','9007199254740992']){const r=get(id);assert.equal(r.status,404);assert.equal(r.headers.get('cache-control'),'private, no-store');assert(!('token' in await r.json()));}
 run("INSERT OR REPLACE INTO settings(key,value) VALUES('guest_comments_enabled','0')");
 assert.equal(get('1').status,403);assert.equal(get('1',{member_id:1}).status,200);
 run("INSERT OR REPLACE INTO settings(key,value) VALUES('comments_enabled','0')");assert.equal(get('1',{member_id:1}).status,403);
 run("INSERT OR REPLACE INTO settings(key,value) VALUES('comments_enabled','1'),('guest_comments_enabled','1')");
});
test('shared forms contain no token; no-JS query view issues a valid token with the same fields',async()=>{
 const post=one(postSelect+' WHERE p.id=1');
 for(const member of [null,{member_id:1,display_name:'Private member sentinel',email:'private@example.test',csrf:'csrf-sentinel'}]){
  const render=path=>renderer.render('src/components/native/CommentForm.astro',{post,member},{},{request:new Request('https://arenaturka.com'+path)});
  const shared=await render('/test'),privateHtml=await render('/test?comment_form=1');
  assert.equal(findOne(n=>n.attribs?.name==='token',parseDocument(shared).children,true).attribs.value,'');assert('disabled' in findOne(n=>n.name==='button'&&n.attribs.type==='submit',parseDocument(shared).children,true).attribs);assert.match(shared,/\/test\?comment_form=1#yorumlar/);
  assert(!shared.includes('csrf-sentinel'));assert(!shared.includes('private@example.test'));
  const token=privateHtml.match(/name="token" value="([^"]+)"/)?.[1];assert(validCommentToken(token,1));
  assert(!('disabled' in findOne(n=>n.name==='button'&&n.attribs.type==='submit',parseDocument(privateHtml).children,true).attribs));assert.equal(shared.includes('Private member sentinel'),!!member);
 }
});
