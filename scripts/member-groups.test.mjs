import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-groups-'));process.env.DATA_DIR=dir;
const {db,all,one,run}=await import('../src/lib/db.mjs');
const {saveGroup,deleteGroup,assignGroup,memberLevels}=await import('../src/lib/member-groups.mjs');
const {POST}=await import('../src/pages/api/manage.ts');
const {nativeComments}=await import('../src/lib/theme.mjs');
run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'one','Bir',1),(2,'two','İki',1)");
run("INSERT INTO categories(id,name,slug) VALUES(1,'Test','test')");
run("INSERT INTO posts(id,title,slug,content,category_id,author_id,created_at,updated_at) VALUES(1,'Test','test','Metin',1,2,1,1)");
const level=()=>memberLevels([1]).get(1),group=name=>one('SELECT * FROM member_groups WHERE name=?',name);
const save=(extra={})=>saveGroup({name:'Test rütbe',kind:'automatic',color:'#123abc',min_comments:'2',...extra});
const post=(fields,admin={csrf:'valid',auth_kind:'member',member_id:1,role:'admin'})=>{const form=new FormData();for(const [k,v]of Object.entries(fields))form.set(k,String(v));return POST({locals:{admin},request:new Request('https://arenaturka.com/api/manage',{method:'POST',body:form}),redirect:(location,status)=>new Response(null,{status,headers:{location}})});};
test('rank tracks approval across imported and account-linked comments; visitors do not earn ranks',()=>{
 assert.equal(level().rank.name,'Yeni Üye');assert.equal(level().remaining,10);
 assert.equal(save().saved,true);
 run("INSERT INTO comments(id,post_id,author_id,author_name,content,created_at) VALUES(1,1,1,'Bir','Eski yorum',1)");
 run("INSERT INTO guest_comments(id,post_id,member_id,author_name,content,created_at,status,request_hash) VALUES(1,1,1,'Bir','Yeni yorum',1,'pending','a'),(2,1,NULL,'Bir','Ziyaretçi',1,'approved','b')");
 assert.equal(level().count,1);assert.equal(level().rank.name,'Yeni Üye');
 run("UPDATE guest_comments SET status='approved' WHERE id=1");assert.equal(level().count,2);assert.equal(level().rank.name,'Test rütbe');
 run("UPDATE comments SET status='hidden' WHERE id=1");assert.equal(level().count,1);assert.equal(level().rank.name,'Yeni Üye');
 run("UPDATE comments SET status='approved' WHERE id=1");
 assert.equal(memberLevels([null,0,999,1,1]).size,1);
});
test('published topics and approved replies share a rank total without multiplying joined counts',()=>{
 assert.equal(level().total,2);assert.equal(level().topics,0);assert.equal(level().comments,2);
 save({name:'Konu eşiği',min_comments:'3'});
 for(const [id,status] of [[2,'published'],[3,'draft'],[4,'archived']])run("INSERT INTO posts(id,title,slug,content,category_id,author_id,status,created_at,updated_at) VALUES(?, 'Konu',?, 'Metin',1,1,?,1,1)",id,'konu-'+id,status);
 assert.equal(level().topics,1);assert.equal(level().comments,2);assert.equal(level().total,3);assert.equal(level().count,3);assert.equal(level().rank.name,'Konu eşiği');
 run("UPDATE posts SET status='archived' WHERE id=2");assert.equal(level().total,2);assert.equal(level().rank.name,'Test rütbe');
 run("UPDATE posts SET status='published' WHERE id IN (2,3)");assert.equal(level().topics,2);assert.equal(level().comments,2);assert.equal(level().total,4);
 run('DELETE FROM posts WHERE id IN (2,3,4)');deleteGroup(group('Konu eşiği').id);
});
test('CRUD validates thresholds, uniqueness, missing targets and immutable group types',()=>{
 for(const min_comments of ['-1','1.5','','NaN','Infinity','1000000001'])assert.equal(save({min_comments}).status,400);
 assert.equal(save({color:'red;display:none'}).status,400);assert.equal(save({name:''}).status,400);assert.equal(save({name:'Other',min_comments:'2'}).status,409);
 assert.equal(save({id:999}).status,404);assert.equal(save({name:'Test rütbe',min_comments:'3'}).status,409);
 assert.equal(save({id:group('Test rütbe').id,kind:'manual'}).status,400);
 assert.equal(save({id:group('Test rütbe').id,name:'Güncel rütbe',min_comments:'3'}).saved,true);assert.equal(level().rank.name,'Yeni Üye');
 assert.equal(deleteGroup(group('Güncel rütbe').id).saved,true);
});
test('manual overrides remain separate from permissions and deletion falls back automatically',()=>{
 assert.equal(save({name:'Rehber',kind:'manual'}).saved,true);const id=group('Rehber').id;
 assert.equal(assignGroup(1,id).saved,true);assert.equal(level().group.name,'Rehber');assert.equal(level().rank.name,'Yeni Üye');
 assert.equal(one('SELECT role FROM members WHERE id=1').role,'member');assert.equal(one('SELECT COUNT(*) n FROM admins').n,0);
 assert.equal(assignGroup(1,group('Katılımcı').id).status,400);assert.equal(assignGroup(999,id).status,404);
 assert.equal(assignGroup(1,0).saved,true);assert.equal(level().group.name,'Yeni Üye');assignGroup(1,id);
 assert.equal(deleteGroup(id).saved,true);assert.equal(one('SELECT assigned_group_id FROM members WHERE id=1').assigned_group_id,null);assert.equal(level().group.name,'Yeni Üye');
});
test('management actions require admin CSRF, confirm deletion, and preserve data on rejection',async()=>{
 const fields={action:'save-member-group',name:'API grubu',kind:'manual',color:'#123abc',csrf:'valid'};
 assert.equal((await post(fields,null)).status,403);assert.equal((await post({...fields,csrf:'wrong'})).status,403);assert.equal(group('API grubu'),undefined);
 assert.equal((await post(fields)).status,303);const id=group('API grubu').id;
 assert.equal((await post({action:'assign-member-group',member_id:1,version:one('SELECT version FROM member_identity_versions WHERE member_id=1').version,group_id:id,csrf:'valid'})).status,303);
 assert.equal((await post({action:'delete-member-group',id,csrf:'valid'})).status,400);assert(group('API grubu'));
 assert.equal((await post({action:'delete-member-group',id,csrf:'valid',confirm:'yes'})).status,303);assert.equal(group('API grubu'),undefined);
});
test('public comments show escaped rank badges, never badges for anonymous visitors',()=>{
 save({name:'<b>Rehber</b>',kind:'manual'});assignGroup(1,group('<b>Rehber</b>').id);
 const html=nativeComments({id:1,slug:'test',comment_count:2},[{id:1,author_id:1,author_name:'Bir',content:'Metin',created_at:1,origin:'source'},{id:-2,author_id:null,author_name:'Bir',content:'Metin',created_at:1,origin:'guest'}]);
 assert.equal((html.match(/class="member-rank"/g)||[]).length,1);assert(html.includes('&lt;b&gt;Rehber&lt;/b&gt;'));assert(html.includes('Ziyaretçi'));
});
test('removing all ranks leaves a safe fallback and preserves members and comments',()=>{
 for(const g of all('SELECT id FROM member_groups'))deleteGroup(g.id);
 assert.equal(level().rank,null);assert.equal(level().group,null);assert.equal(level().next,null);
 assert.equal(one('SELECT COUNT(*) n FROM members').n,2);assert.equal(one('SELECT COUNT(*) n FROM comments').n,1);assert.equal(one("SELECT value FROM settings WHERE key='member_groups_initialized'").value,'1');
});
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
