import {request as httpRequest} from 'node:http';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
function fetch(url,{method='GET',headers={},body}={}){return new Promise((resolve,reject)=>{const req=httpRequest(url,{method,headers},res=>{const chunks=[];res.on('data',chunk=>chunks.push(chunk));res.on('end',()=>resolve(new Response(Buffer.concat(chunks),{status:res.statusCode,headers:res.headers})));});req.on('error',reject);req.end(body?.toString());});}
// Synthetic data only; never accepts a live database or an external target.
const dir=mkdtempSync(join(tmpdir(),'arena-roles-http-'));process.env.DATA_DIR=dir;delete process.env.ARENA_SCHEMA_PREPARED;
const {db,run,one}=await import('../src/lib/db.mjs');
// Fixture writes may overlap deferred server audit writes; only this test driver waits.
// The child HTTP server retains production busy_timeout=0 and admission checks.
db.exec('PRAGMA busy_timeout=5000');
const {createMemberSession,readMemberSession,grantAdminSession}=await import('../src/lib/member-auth.mjs');
const {digest,hashPassword}=await import('../src/lib/core.mjs');
const {memberIdentityVersion}=await import('../src/lib/member-identity.mjs');
const {contentVersion}=await import('../src/lib/content-history.mjs');
const now=Math.floor(Date.now()/1000),accounts={};
for(const [i,role] of ['admin','editor','writer','member'].entries()){
 const id=i+1;run('INSERT INTO members(id,login,display_name,email,registered_at,role,source_active) VALUES(?,?,?,?,?,?,1)',id,'roles'+id,'Role '+id,'role'+id+'@example.test',now,role);
 const raw=createMemberSession(id,now,{adminVerified:true}),member=readMemberSession(raw);accounts[role]={id,raw,member};
}
run("INSERT INTO admins(id,username,password_hash) VALUES(1,'legacy-fixture',?)",await hashPassword('synthetic role fixture password'));run('INSERT INTO sessions VALUES(?,?,?,?)',digest('legacy-role-session'),1,'legacy-csrf',now+43200);
run("INSERT INTO member_groups(id,name,kind,color) VALUES(999,'Moderatör','manual','#123456')");run('UPDATE members SET assigned_group_id=999 WHERE id=4');
run("INSERT INTO categories(id,name,slug) VALUES(1,'Fixture','fixture')");
for(const [id,author,status] of [[1,3,'draft'],[2,2,'draft'],[3,3,'published']])run('INSERT INTO posts(id,title,slug,content,category_id,author_id,status,created_at,updated_at) VALUES(?,?,?,?,1,?,?,?,?)',id,'Fixture '+id,'role-fixture-'+id,'<p>Body</p>',author,status,now,now);
const socket=createServer();await new Promise(resolve=>socket.listen(0,'127.0.0.1',resolve));const port=socket.address().port;await new Promise(resolve=>socket.close(resolve));
let output='';const child=spawn(process.execPath,['dist/server/entry.mjs'],{env:{...process.env,DATA_DIR:dir,HOST:'127.0.0.1',PORT:String(port)},stdio:['ignore','pipe','pipe']});child.stdout.on('data',d=>output+=d);child.stderr.on('data',d=>output+=d);
const base='http://127.0.0.1:'+port;
const headers=role=>({Host:'arenaturka.com','X-Forwarded-Proto':'https',Origin:'https://arenaturka.com',cookie:role==='legacy'?'arena_admin=legacy-role-session':'arena_member='+accounts[role].raw});
const get=(role,path)=>fetch(base+path,{headers:headers(role)});
const post=(role,fields,extra={})=>fetch(base+'/api/manage',{method:'POST',headers:{...headers(role),'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json',...extra},body:new URLSearchParams({csrf:role==='legacy'?'legacy-csrf':accounts[role].member.csrf,...fields})});
try{
 let ready=false;for(let i=0;i<150;i++){try{await fetch(base+'/api/media');ready=true;break;}catch{if(child.exitCode!==null)throw new Error(output);await new Promise(r=>setTimeout(r,100));}}assert(ready,output);
 for(const role of ['admin','legacy']){assert.equal((await get(role,'/admin/uyeler')).status,200);assert.equal((await get(role,'/admin')).status,200);}
 const rejectedReauth=await fetch(base+'/api/login',{method:'POST',headers:{...headers('legacy'),'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({username:'legacy-fixture',password:'synthetic role fixture password',reauth_session:'wrong-csrf'})});
 assert.equal(rejectedReauth.status,401);
 const reauth=await fetch(base+'/api/login',{method:'POST',headers:{...headers('legacy'),'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({username:'legacy-fixture',password:'synthetic role fixture password',reauth_session:'legacy-csrf'})});
 assert.equal(reauth.status,303);assert(reauth.headers.get('set-cookie').includes('arena_admin=legacy-role-session'));
 assert.equal(one('SELECT csrf FROM sessions WHERE token_hash=?',digest('legacy-role-session')).csrf,'legacy-csrf');
 const membersHTML=await (await get('admin','/admin/uyeler')).text();
 assert(membersHTML.includes('YETKİ'));assert(membersHTML.includes('Grup / rütbe:'));
 const administratorGroup=membersHTML.split('Yöneticiler</th>')[1]?.split('</tbody>')[0];assert(administratorGroup);assert(!administratorGroup.includes('Role 4'));assert(!administratorGroup.includes('Role 2'));assert(!administratorGroup.includes('Role 3'));
 assert.equal((await get('member','/api/media')).status,401);
 assert.equal((await get('writer','/admin')).headers.get('location'),'/admin/yazilarim');
 assert.equal((await get('editor','/admin')).headers.get('location'),'/admin/haberler');
 for(const role of ['writer','editor'])for(const path of ['/admin/uyeler','/admin/ayarlar','/admin/teknik','/api/export','/api/maintenance','/api/newsroom/token'])assert.equal((await get(role,path)).status,403,role+' '+path);
 const writerPage=await get('writer','/admin/yazilarim');assert.equal(writerPage.status,200);const html=await writerPage.text();assert(html.includes('Fixture 1'));assert(!html.includes('Fixture 2'));assert(!html.includes('href="/admin/uyeler"'));
 assert.equal((await get('writer','/admin/duzenle/1')).status,200);assert.equal((await get('writer','/admin/duzenle/2')).status,403);assert.equal((await get('writer','/admin/duzenle/3')).status,403);
 assert.equal((await get('writer','/role-fixture-1?preview=1')).status,200);assert.equal((await get('writer','/role-fixture-2?preview=1')).status,404);
 assert.equal((await post('writer',{action:'publish-post',id:1,version:contentVersion('post',1)})).status,403);
 assert.equal((await post('editor',{action:'update-member',id:4,role:'admin',version:memberIdentityVersion(4)})).status,403);
 const fields={action:'save-post',id:1,version:contentVersion('post',1),title:'Writer draft',content:'<p>Hâlâ içerik</p>',category_id:1,author_id:3,status:'draft',submit_review:'yes'};
 assert.equal((await post('writer',{...fields,csrf:'invalid'})).status,403);
 assert.equal((await post('writer',fields,{Origin:'https://invalid.test'})).status,403);
 assert.equal((await post('writer',{...fields,author_id:2})).status,403);
 assert.equal((await post('writer',fields)).status,200);
 assert(one('SELECT 1 FROM post_review_requests WHERE post_id=1'));
 assert((await (await get('editor','/admin/haberler?durum=draft')).text()).includes('İnceleme bekliyor'));
 assert.equal((await post('writer',fields)).status,409);
 assert.equal((await post('editor',{action:'publish-post',id:1,version:contentVersion('post',1)})).status,200);
 assert.equal(one('SELECT status FROM posts WHERE id=1').status,'published');
 const memberEdit=id=>({...one('SELECT id,login,display_name,email FROM members WHERE id=?',id),version:memberIdentityVersion(id),action:'update-member',group_id:0});
 assert.equal((await post('admin',{...memberEdit(1),role:'member'})).status,409);
 run('UPDATE admin_elevations SET verified_at=verified_at-601 WHERE session_hash=?',accounts.admin.member.token_hash);
 assert.equal((await post('admin',{...memberEdit(4),role:'writer'})).status,401);
 assert.equal((await get('admin','/admin/dogrula?yenile=1')).status,200);
 assert(grantAdminSession(accounts.admin.member.token_hash));
 const original=memberEdit(4);assert.equal((await post('admin',{...original,role:'writer'})).status,200);assert.equal((await post('admin',{...original,role:'editor'})).status,409);
 assert.equal(one('SELECT role FROM members WHERE id=4').role,'writer');
 assert.equal((await get('member','/api/media')).status,401); // Promotion never elevates an existing session.
 assert.equal((await post('admin',{...memberEdit(2),role:'member'})).status,200);
 assert.equal((await get('editor','/api/media')).status,401);
 assert.equal((await get('admin','/admin/uyeler')).status,200);
 // Role revocation while a real SQLite lock holds a write must stop that write.
 run("UPDATE members SET role='editor' WHERE id=2");assert(grantAdminSession(accounts.editor.member.token_hash));
 db.exec('BEGIN IMMEDIATE');
 const pending=post('editor',{action:'save-post',id:2,version:contentVersion('post',2),title:'Must not commit',content:'<p>Pending edit</p>',category_id:1,author_id:2,status:'draft'});
 await new Promise(resolve=>setTimeout(resolve,150));
 run("UPDATE members SET role='member' WHERE id=2");db.exec('COMMIT');
 assert.equal((await pending).status,401);assert.equal(one('SELECT title FROM posts WHERE id=2').title,'Fixture 2');
 // Another administrator named Boss and labelled Kurucu still cannot delete or take over the founder.
 run("INSERT INTO members(id,login,display_name,email,registered_at,role,source_active) VALUES(5,'other-admin','Boss','other@example.test',1,'admin',1)");
 run("INSERT INTO member_groups(id,name,kind,color) VALUES(1000,'Kurucu','manual','#123456')");run('UPDATE members SET assigned_group_id=1000 WHERE id=5');
 const otherRaw=createMemberSession(5,undefined,{adminVerified:true});accounts.otheradmin={id:5,raw:otherRaw,member:readMemberSession(otherRaw)};
 run("UPDATE members SET role='editor' WHERE id=2");assert(grantAdminSession(accounts.editor.member.token_hash));
 for(const role of ['writer','editor','otheradmin','legacy']){
  for(const action of ['delete-post','archive-post','delete-page','trash-page','delete-media','delete-tag','delete-tags','delete-category','delete-album','delete-poll','trash-poll','delete-comment','delete-game'])assert.equal((await post(role,{action,id:2,version:contentVersion('post',2),confirm:'yes'})).status,403,role+' '+action);
  for(const action of ['moderate-comment','bulk-comments'])assert.equal((await post(role,{action,status:'trash',id:1,version:0,selection:'{"id":1,"version":0}',confirm:'yes'})).status,403);
  assert.equal((await get(role,'/api/content-transfers')).status,403);
 }
 assert.equal((await post('otheradmin',{...memberEdit(1),email:'takeover@example.test'})).status,403);
 assert.equal(one('SELECT email FROM members WHERE id=1').email,'role1@example.test');
 assert.equal(one('SELECT title FROM posts WHERE id=2').title,'Fixture 2');
 assert.equal((await post('admin',{action:'delete-post',id:2,version:contentVersion('post',2),confirm:'yes',csrf:'wrong'})).status,403);
 assert.equal((await post('admin',{action:'delete-post',id:2,version:contentVersion('post',2),confirm:'yes'})).status,200);
 assert(!one('SELECT 1 FROM posts WHERE id=2'));
 console.log('PASS roles HTTP: writer ownership/review/publication, editor boundaries, CSRF, version conflicts, recent verification, immediate revocation, preserved member/legacy administrators');
}finally{child.kill('SIGTERM');if(child.exitCode===null)await new Promise(resolve=>child.once('exit',resolve));db.close();rmSync(dir,{recursive:true,force:true});}
