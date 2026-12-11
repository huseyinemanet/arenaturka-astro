import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const directory=mkdtempSync(join(tmpdir(),'arena-roles-'));process.env.DATA_DIR=directory;
const {db,one,run}=await import('../src/lib/db.mjs');
const {createMember,updateMember}=await import('../src/lib/create-member.mjs');
const {memberIdentityVersion,memberAudit}=await import('../src/lib/member-identity.mjs');
const {createMemberSession,readMemberSession,memberAdminSession,grantAdminSession}=await import('../src/lib/member-auth.mjs');
const {routeAllowed,actionAllowed}=await import('../src/lib/roles.mjs');
const {roleVerification}=await import('../src/lib/role-verification.mjs');
const {savePost}=await import('../src/lib/management-actions/content');
const {dispatchManagementAction}=await import('../src/lib/management-actions');
const {deleteMember}=await import('../src/lib/delete-content.mjs');
let seq=0;
function account(role='member'){
 const n=++seq,id=createMember({login:'roles'+n,display_name:'Role '+n,email:'role'+n+'@example.test'}).id!;
 if(role!=='member')run('UPDATE members SET role=? WHERE id=?',role,id);
 const raw=createMemberSession(id,undefined,{adminVerified:true}),member=readMemberSession(raw)!;
 return {id,raw,member,principal:memberAdminSession(member)!};
}
function edit(id:number){return {...one('SELECT id,login,display_name,email,role FROM members WHERE id=?',id),version:memberIdentityVersion(id)};}
const admin=account('admin'),writer=account('writer'),editor=account('editor'),other=account('writer');
const category=Number(run("INSERT INTO categories(name,slug) VALUES('Roles','roles')").lastInsertRowid);
function postForm(author=writer.id,overrides:Record<string,unknown>={}){
 const f=new FormData();for(const [k,v] of Object.entries({title:'Role post '+ ++seq,content:'<p>Article content</p>',category_id:category,author_id:author,status:'draft',version:0,...overrides}))f.set(k,String(v));return f;
}
test('Role allowlists reject privileged pages, APIs, unknown routes and forged management actions',async()=>{
 const member=account();assert.equal(member.principal,null);
 for(const a of [writer,editor])for(const path of ['/admin/uyeler','/admin/ayarlar','/admin/teknik','/api/export','/api/maintenance','/api/newsroom/token','/api/content-transfers','/api/new-future-api'])assert.equal(routeAllowed(a.principal,path),false,path);
 assert(routeAllowed(writer.principal,'/admin/duzenle/yeni'));assert(!routeAllowed(writer.principal,'/admin/haberler'));assert(routeAllowed(editor.principal,'/admin/haberler'));
 for(const a of [writer,editor])for(const action of ['update-member','create-member','delete-member','save-settings','save-member-group','retry-member-mail','save-game-profile']){
  assert(!actionAllowed(a.principal,action));
  const result=await dispatchManagementAction({admin:a.principal,action} as any);assert.equal(result.status,403);
 }
 assert(!actionAllowed(writer.principal,'publish-post'));assert(actionAllowed(editor.principal,'publish-post'));assert(routeAllowed(admin.principal,'/api/maintenance'));
});
test('Writer cannot publish, impersonate another author, change another draft or modify a published post',async()=>{
 const ctx={now:Math.floor(Date.now()/1000),admin:writer.principal};
 assert.equal((await savePost(postForm(writer.id,{status:'published'}),ctx)).status,403);
 assert.equal((await savePost(postForm(other.id),ctx)).status,403);
 const saved=await savePost(postForm(),ctx);assert(saved.id);
 const foreign=await savePost(postForm(other.id),{...ctx,admin:editor.principal});assert(foreign.id);
 assert.equal((await savePost(postForm(writer.id,{id:foreign.id,version:foreign.version}),ctx)).status,403);
 assert.equal((await savePost(postForm(writer.id,{id:saved.id,version:saved.version,submit_review:'yes'}),ctx)).id,saved.id);
 assert(one('SELECT 1 FROM post_review_requests WHERE post_id=?',saved.id));
 const {contentVersion}=await import('../src/lib/content-history.mjs');
 const published=await savePost(postForm(writer.id,{id:saved.id,version:contentVersion('post',saved.id),status:'published'}),{...ctx,admin:editor.principal});assert(published.id);
 assert(!one('SELECT 1 FROM post_review_requests WHERE post_id=?',saved.id));
 assert.equal((await savePost(postForm(writer.id,{id:saved.id,version:published.version}),ctx)).status,403);
});
test('Role changes require trusted permission, valid role and current version; audit and elevation revocation are atomic',()=>{
 const target=account('writer'),stale=edit(target.id);
 assert.equal(updateMember({...stale,role:'admin'}).status,403);
 assert.equal(updateMember({...stale,role:'owner'},{allowRoleChange:true}).status,400);
 assert.equal(updateMember({...stale,role:'editor'},{actor:'admin:fixture',allowRoleChange:true}).saved,true);
 assert.equal(memberAdminSession(readMemberSession(target.raw)),null);
 assert.equal(updateMember({...stale,role:'admin'},{allowRoleChange:true}).status,409);
 assert(memberAudit(target.id).some(a=>a.actor==='admin:fixture'&&a.fields.includes('role')));
 assert.equal(grantAdminSession(target.member.token_hash),true);
 assert.equal(memberAdminSession(readMemberSession(target.raw))?.role,'editor');
});
test('Last active administrator survives role changes, deletion and direct/previous-image writes',()=>{
 assert.equal(updateMember({...edit(admin.id),role:'member'},{allowRoleChange:true}).status,409);
 assert.equal(deleteMember(admin.id).status,409);
 assert.throws(()=>run('UPDATE members SET role=? WHERE id=?','writer',admin.id),/LAST_ACTIVE_ADMIN/);
 assert.throws(()=>run('UPDATE members SET source_active=0 WHERE id=?',admin.id),/LAST_ACTIVE_ADMIN/);
 assert.throws(()=>run('DELETE FROM members WHERE id=?',admin.id),/LAST_ACTIVE_ADMIN/);
 assert(memberAdminSession(readMemberSession(admin.raw)));
});
test('Changing roles requires recent verification for member and legacy administrators',()=>{
 assert.equal(roleVerification(admin.principal),null);assert.equal(roleVerification(writer.principal)?.status,403);
 run('UPDATE admin_elevations SET verified_at=verified_at-601 WHERE session_hash=?',admin.member.token_hash);
 assert.equal(roleVerification(admin.principal)?.status,401);
 assert(grantAdminSession(admin.member.token_hash));assert.equal(roleVerification(admin.principal),null);
 const id=Number(run("INSERT INTO admins(username,password_hash) VALUES('role-legacy','disabled')").lastInsertRowid),now=Math.floor(Date.now()/1000);
 run('INSERT INTO sessions VALUES(?,?,?,?)','role-legacy-token',id,'csrf',now+43200);
 assert.equal(roleVerification({token_hash:'role-legacy-token'}),null);
 run('UPDATE sessions SET expires_at=? WHERE token_hash=?',now+43200-601,'role-legacy-token');
 assert.equal(roleVerification({token_hash:'role-legacy-token'})?.reauthenticate,'/admin/giris?yenile=1');
});
test('Only the stable founder identity can delete; ranks, names and legacy sessions cannot grant it',async()=>{
 const {canDeleteContent}=await import('../src/lib/roles.mjs');
 assert(canDeleteContent(admin.principal));
 const otherAdmin={...editor.principal,role:'admin',username:'Boss',group:'Kurucu'};
 const legacy={admin_id:1,username:'Boss',csrf:'x',token_hash:'x',expires_at:4102444800};
 for(const principal of [writer.principal,editor.principal,otherAdmin,legacy]){
  assert(!canDeleteContent(principal));
  for(const action of ['delete-post','archive-post','trash-page','delete-page','delete-media','delete-category','delete-tag','delete-tags','delete-album','delete-poll','trash-poll','delete-comment','delete-game']){
   assert(!actionAllowed(principal,action));
   assert.equal((await dispatchManagementAction({admin:principal,action,form:new FormData()} as any)).status,403);
  }
  for(const action of ['bulk-comments','moderate-comment']){
   const form=new FormData();form.set('status','trash');
   assert.equal((await dispatchManagementAction({admin:principal,action,form} as any)).status,403);
  }
  assert(!routeAllowed(principal,'/api/content-transfers','POST'));
 }
 for(const action of ['update-member','delete-member']){
  const form=new FormData();form.set('id','1');
  assert.equal((await dispatchManagementAction({admin:otherAdmin,action,form} as any)).status,403);
 }
 assert(actionAllowed(editor.principal,'save-post'));assert(actionAllowed(editor.principal,'publish-post'));
});
test.after(()=>{db.close();rmSync(directory,{recursive:true,force:true});});
