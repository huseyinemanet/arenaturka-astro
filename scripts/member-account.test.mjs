import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-account-'));process.env.DATA_DIR=dir;
const {db,run,one}=await import('../src/lib/db.mjs');
const {createMemberSession,readMemberSession}=await import('../src/lib/member-auth.mjs');
const {submitMemberAccount,memberAccount}=await import('../src/lib/member-account.mjs');
for(const id of [1,2])run('INSERT INTO members(id,login,display_name,email,registered_at) VALUES(?,?,?,?,1)',id,'member'+id,'Member '+id,'member'+id+'@gmail.com');
const raw=createMemberSession(1),other=createMemberSession(1),second=createMemberSession(2),member=readMemberSession(raw);
const url=new URL('https://arenaturka.com/hesabim');
const context=(origin=url.origin,actor=member)=>({url,request:new Request(url,{method:'POST',headers:{Origin:origin}}),locals:{member:actor}});
const form=(action,extra={})=>{const f=new FormData();for(const [key,value] of Object.entries({csrf:member.csrf,version:one('SELECT version FROM member_identity_versions WHERE member_id=1').version,action,...extra}))f.set(key,value);return f;};
test('Profile changes use session identity and accept only the display name',async()=>{
 const response=await submitMemberAccount(context(),form('profile',{display_name:'Yeni ad',id:'2',role:'admin',email:'attacker@example.com'}));
 assert.equal(response.status,303);assert.equal(one('SELECT display_name FROM members WHERE id=1').display_name,'Yeni ad');
 assert.equal(one('SELECT display_name FROM members WHERE id=2').display_name,'Member 2');
 assert.equal(one('SELECT role,email FROM members WHERE id=1').role,'member');assert.equal(one('SELECT email FROM members WHERE id=1').email,'member1@gmail.com');
 for(const display_name of ['', 'x','a'.repeat(61),'bad\nname'])assert.equal((await submitMemberAccount(context(),form('profile',{display_name}))).status,400);
});
test('Profile and session actions reject missing sessions, foreign origins and invalid CSRF',async()=>{
 for(const action of ['profile','revoke-others','password']){
  assert.equal((await submitMemberAccount(context('https://external.example'),form(action))).status,403);
  assert.equal((await submitMemberAccount(context(url.origin,null),form(action))).status,403);
  assert.equal((await submitMemberAccount(context(),form(action,{csrf:'invalid'}))).status,403);
 }
 assert(readMemberSession(other));assert.equal(one('SELECT display_name FROM members WHERE id=1').display_name,'Yeni ad');
});
test('Revoking other sessions preserves this device and every other member',async()=>{
 assert.equal(memberAccount(member).sessions,2);
 assert.equal((await submitMemberAccount(context(),form('revoke-others',{id:'2'}))).status,303);
 assert.equal(readMemberSession(other),undefined);assert(readMemberSession(raw));assert(readMemberSession(second));assert.equal(memberAccount(member).sessions,1);
 run('UPDATE members SET source_active=0 WHERE id=1');
 assert.equal((await submitMemberAccount(context(),form('profile',{display_name:'Blocked'}))).status,403);
});
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
test('Changing a password requires the current secret and revokes other devices',async()=>{
 const {hashMemberPassword,checkMemberPassword}=await import('../src/lib/member-credentials.mjs');
 run('UPDATE members SET source_active=1 WHERE id=1');
 const hash=await hashMemberPassword('original password 123');
 run('INSERT INTO member_credentials VALUES(1,?,?,1)',hash,member.email);
 const another=createMemberSession(1);
 assert.equal((await submitMemberAccount(context(),form('password',{current_password:'wrong',password:'replacement password 123'}))).status,400);
 assert(readMemberSession(another));
 assert.equal((await submitMemberAccount(context(),form('password',{current_password:'original password 123',password:'replacement password 123'}))).status,303);
 assert(readMemberSession(raw));assert.equal(readMemberSession(another),undefined);assert(readMemberSession(second));
 assert(await checkMemberPassword('replacement password 123',one('SELECT password_hash FROM member_credentials WHERE member_id=1').password_hash));
});
