import test,{beforeEach,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-delete-content-'));process.env.DATA_DIR=dir;
const {db,one,run}=await import('../src/lib/db.mjs');
const {deletePost,deleteMember,deleteComment}=await import('../src/lib/delete-content.mjs');
const {slugOwner}=await import('../src/lib/post-slugs.mjs');
const {POST}=await import('../src/pages/api/manage');
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
beforeEach(()=>{
 for(const table of ['member_sessions','google_accounts','post_tags','source_hashtag_relations','post_slug_history','comments','guest_comments','posts','members','categories','tags','media'])run('DELETE FROM '+table);
 run("INSERT INTO members(id,login,display_name,email,registered_at) VALUES(1,'one','Bir','one@example.test',1),(2,'two','İki','two@example.test',1),(3,'empty','Boş','',1)");
 run("INSERT INTO categories(id,name,slug) VALUES(1,'Test','test')");
 run("INSERT INTO posts(id,title,slug,content,category_id,author_id,status,created_at,updated_at) VALUES(1,'Silinecek','silinecek','Test',1,1,'published',1,1),(2,'Kalacak','kalacak','Test',1,1,'draft',1,1)");
 run("INSERT INTO comments(id,post_id,author_id,author_name,content,created_at,status) VALUES(1,1,2,'İki','Silinecek yorum',1,'approved'),(2,2,1,'Bir','Kalacak yorum',1,'hidden')");
 run("INSERT INTO guest_comments(id,post_id,member_id,author_name,author_email,content,created_at,status,request_hash) VALUES(1,1,NULL,'Ziyaretçi','guest@example.test','Silinecek',1,'approved','one'),(2,2,1,'Bir','one@example.test','Kalacak',1,'pending','two')");
 run("INSERT INTO tags(id,name,normalized,letter,source_usage_count,created_at) VALUES(1,'Etiket','etiket','E',1,1)");
 run('INSERT INTO post_tags VALUES(1,1),(2,1)');run('INSERT INTO source_hashtag_relations VALUES(1,1,99,1)');run("INSERT INTO post_slug_history VALUES('eski-adres',1,1)");
 run("INSERT INTO media(id,filename,sha256,mime,size,created_at) VALUES(1,'shared.png','hash','image/png',1,1)");
 run("INSERT INTO member_sessions VALUES('session',1,'csrf',9999999999)");run("INSERT INTO google_accounts VALUES('google-subject',1,1)");
});
const n=(table:string)=>one('SELECT COUNT(*) n FROM '+table).n;
const {contentVersion}=await import('../src/lib/content-history.mjs');
const post=async(fields:Record<string,string>,admin:any={csrf:'valid'},accept='application/json')=>{const data=new FormData();for(const [k,v]of Object.entries({...((fields.action==='delete-post'&&fields.id)?{version:String(contentVersion('post',Number(fields.id)))}:{}),...fields}))data.set(k,v);return POST({request:new Request('https://arenaturka.com/api/manage',{method:'POST',body:data,headers:{Accept:accept}}),locals:{admin},redirect:(location:string,status:number)=>new Response(null,{status,headers:{location}})} as any);};
test('Permanent deletions require authenticated CSRF, explicit consent and valid IDs',async()=>{
 for(const action of ['delete-post','delete-member','delete-comment']){
  assert.equal((await post({action,id:'1',csrf:'valid',confirm:'yes'},null)).status,403);
  assert.equal((await post({action,id:'1',csrf:'wrong',confirm:'yes'})).status,403);
  assert.equal((await post({action,id:'1',csrf:'valid'})).status,400);
  assert.equal((await post({action,id:'-1',csrf:'valid',confirm:'yes'})).status,400);
 }
 assert.equal(n('members'),3);assert.equal(n('posts'),2);
});
test('Deleting an article removes every dependent record but retains unrelated content and shared assets',async()=>{
 const response=await post({action:'delete-post',id:'1',csrf:'valid',confirm:'yes'});assert.equal(response.status,200);assert.deepEqual(await response.json(),{ok:true,message:'Haber kalıcı olarak silindi.',location:'/admin/haberler'});
 assert.equal(one('SELECT id FROM posts WHERE id=1'),undefined);assert.equal(n('posts'),1);assert.equal(n('comments'),1);assert.equal(n('guest_comments'),1);assert.equal(n('post_tags'),1);assert.equal(n('source_hashtag_relations'),0);assert.equal(n('post_slug_history'),0);assert.equal(slugOwner('eski-adres'),undefined);assert.equal(slugOwner('silinecek'),undefined);
 for(const table of ['tags','categories','media'])assert.equal(n(table),1);
 assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);assert.equal(deletePost(1).status,404);
});
test('Native article deletion redirects directly to the canonical listing',async()=>{
 const response=await post({action:'delete-post',id:'1',csrf:'valid',confirm:'yes'},{csrf:'valid'},'text/html');
 assert.equal(response.status,303);
 assert.equal(response.headers.get('location'),'/admin/haberler');
 assert.equal(one('SELECT id FROM posts WHERE id=1'),undefined);
 assert.equal(n('posts'),1);
 assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
});
test('Member deletion requires a different existing recipient when any content exists',()=>{
 for(const target of [0,1,999,-1,1.5])assert.equal(deleteMember(1,target).status,400);
 assert.equal(n('members'),3);assert.equal(n('member_sessions'),1);assert.equal(n('google_accounts'),1);assert.equal(one('SELECT author_id FROM posts WHERE id=1').author_id,1);
 assert.equal(deleteMember(3).deleted,true);assert.equal(n('members'),2);
});
test('Member transfer preserves all statuses and content, updates author identity and revokes login',async()=>{
 const response=await post({action:'delete-member',id:'1',version:String(one('SELECT version FROM member_identity_versions WHERE member_id=1').version),transfer_to:'2',csrf:'valid',confirm:'yes'});assert.equal(response.status,200);assert.equal((await response.json()).location,'/admin/uyeler');
 assert.equal(one('SELECT id FROM members WHERE id=1'),undefined);assert.equal(n('posts'),2);assert.equal(n('comments'),2);assert.equal(n('guest_comments'),2);
 assert.equal(one('SELECT author_id FROM posts WHERE id=1').author_id,2);assert.equal(one('SELECT author_id FROM posts WHERE id=2').author_id,2);
 assert.equal(one('SELECT author_name FROM comments WHERE id=2').author_name,'İki');assert.equal(one('SELECT author_id FROM comments WHERE id=2').author_id,2);
 assert.equal(one('SELECT member_id FROM guest_comments WHERE id=2').member_id,2);assert.equal(one('SELECT author_email FROM guest_comments WHERE id=2').author_email,'two@example.test');assert.equal(one('SELECT member_id FROM guest_comments WHERE id=1').member_id,null);
 assert.equal(n('member_sessions'),0);assert.equal(n('google_accounts'),0);assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
});
test('A database failure rolls back dependent deletions, author transfers and session revocation',()=>{
 db.exec("CREATE TRIGGER fail_post BEFORE DELETE ON posts BEGIN SELECT RAISE(ABORT,'blocked'); END;");
 try{assert.throws(()=>deletePost(1),/blocked/);assert.equal(n('comments'),2);assert.equal(n('guest_comments'),2);assert.equal(n('post_tags'),2);assert.equal(n('post_slug_history'),1);}finally{db.exec('DROP TRIGGER fail_post');}
 db.exec("CREATE TRIGGER fail_member BEFORE DELETE ON members BEGIN SELECT RAISE(ABORT,'blocked'); END;");
 try{assert.throws(()=>deleteMember(1,2),/blocked/);assert.equal(one('SELECT author_id FROM posts WHERE id=1').author_id,1);assert.equal(n('member_sessions'),1);assert.equal(n('google_accounts'),1);}finally{db.exec('DROP TRIGGER fail_member');}
});

test('Comment deletion targets only the declared origin even when IDs overlap',async()=>{
 // Both tables contain id=1; the guest view exposes it as -1.
 assert.equal(deleteComment(1,'other').status,400);assert.equal(deleteComment(1,'').status,400);assert.equal(deleteComment(-1,'source').status,400);assert.equal(deleteComment(1.5,'guest').status,400);
 const guest=await post({action:'delete-comment',id:'-1',origin:'guest',csrf:'valid',confirm:'yes'});
 assert.equal(guest.status,200);assert.deepEqual(await guest.json(),{ok:true,message:'Yorum kalıcı olarak silindi.',location:'/admin/yorumlar'});
 assert.equal(one('SELECT id FROM guest_comments WHERE id=1'),undefined);assert.equal(one('SELECT id FROM comments WHERE id=1').id,1);
 assert.equal(n('posts'),2);assert.equal(n('members'),3);assert.equal(n('comments'),2);assert.equal(n('guest_comments'),1);
 const source=await post({action:'delete-comment',id:'1',origin:'source',csrf:'valid',confirm:'yes'});assert.equal(source.status,200);
 assert.equal(one('SELECT id FROM comments WHERE id=1'),undefined);assert.equal(n('posts'),2);assert.equal(n('guest_comments'),1);
 assert.equal(deleteComment(1,'source').status,404);assert.equal(deleteComment(-1,'guest').status,404);assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
});
