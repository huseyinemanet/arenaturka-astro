import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-admin-confirm-'));process.env.DATA_DIR=dir;
const {db,run}=await import('../src/lib/db.mjs');
const {createMemberSession,readMemberSession,memberAdminSession}=await import('../src/lib/member-auth.mjs');
const {hashMemberPassword}=await import('../src/lib/member-credentials.mjs');
const {verifyAdminPassword}=await import('../src/lib/admin-elevation.mjs');
const {passwordPool}=await import('../src/lib/password-pool.mjs');
const password='synthetic confirmation password 123';
let sequence=0;
async function fixture(){
 const id=++sequence,email='confirm'+id+'@example.test';
 run("INSERT INTO members(id,login,display_name,email,registered_at,role,source_active) VALUES(?,?,?, ?,1,'admin',1)",id,'confirm'+id,'Confirm',email);
 run('INSERT INTO member_credentials VALUES(?,?,?,1)',id,await hashMemberPassword(password),email);
 const raw=createMemberSession(id),member=readMemberSession(raw);
 const form=new FormData();form.set('csrf',member.csrf);form.set('password',password);
 const request=new Request('https://arenaturka.com/admin/dogrula',{method:'POST',headers:{Origin:'https://arenaturka.com'}});
 return {id,raw,member,form,context:{request,url:new URL(request.url),locals:{member}}};
}
test('Password reauthentication requires CSRF/Origin/current credentials and keeps the same membership session',async()=>{
 const a=await fixture();a.form.set('csrf','invalid');assert.equal((await verifyAdminPassword(a.context,a.form)).status,403);
 a.form.set('csrf',a.member.csrf);a.form.set('password','wrong');assert.equal((await verifyAdminPassword(a.context,a.form)).status,401);
 a.form.set('password',password);assert.equal((await verifyAdminPassword(a.context,a.form)).status,303);
 assert(memberAdminSession(readMemberSession(a.raw)));assert.equal(readMemberSession(a.raw).token_hash,a.member.token_hash);
});
test('Captured administrator identity cannot authorize after a concurrent role/credential change',async()=>{
 const a=await fixture();const pending=verifyAdminPassword(a.context,a.form);
 run("UPDATE members SET role='member' WHERE id=?",a.id);
 assert.notEqual((await pending).status,303);assert.equal(memberAdminSession(readMemberSession(a.raw)),null);
});
test.after(()=>{passwordPool().close();db.close();rmSync(dir,{recursive:true,force:true});});
