import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-credentials-'));process.env.DATA_DIR=dir;
const {db,run,one}=await import('../src/lib/db.mjs');
const auth=await import('../src/lib/member-credentials.mjs');
const {readMemberSession,createMemberSession}=await import('../src/lib/member-auth.mjs');
const origin='https://arenaturka.com',jar=new Map([['arena_auth_form','a'.repeat(64)]]),sent=[];
const cookies={get:key=>jar.has(key)?{value:jar.get(key)}:undefined,set:(key,value)=>jar.set(key,value),delete:key=>jar.delete(key)};
const context={url:new URL(origin+'/kayit'),request:new Request(origin+'/kayit',{method:'POST',headers:{Origin:origin,'x-real-ip':'test-only'}}),cookies,locals:{}};
const form=(action,values={})=>{const f=new FormData();for(const [k,v]of Object.entries({csrf:'a'.repeat(64),action,...values}))f.set(k,v);return f;};
const send=(email,purpose,raw)=>sent.push({email,purpose,raw});
const submit=f=>auth.submitMemberEntry(context,f,{send,mailReady:true});
const signup=()=>form('register',{login:'newmember',display_name:'New Member',email:'new@example.test',password:'valid password 123',terms:'1',role:'admin'});
test('Email registration stays closed until enabled and requires CSRF, consent and email delivery',async()=>{
 assert.equal((await submit(signup())).status,403);
 run("INSERT INTO settings VALUES('member_registration_enabled','1')");
 assert.equal((await submit(form('register',{csrf:'bad'}))).status,403);
 assert.equal((await auth.submitMemberEntry({...context,request:new Request(context.url,{method:'POST',headers:{Origin:'https://evil.test'}})},signup(),{send,mailReady:true})).status,403);
 const noTerms=signup();noTerms.delete('terms');assert.equal((await submit(noTerms)).status,400);
 assert.equal((await auth.submitMemberEntry(context,signup(),{send,mailReady:false})).status,503);
 assert.equal(one('SELECT COUNT(*) n FROM members').n,0);
});
test('Email registration activates only after confirmation and never grants admin access',async()=>{
 assert.equal((await submit(signup())).status,303);assert.equal(one('SELECT COUNT(*) n FROM members').n,0);
 const raw=sent.at(-1).raw;assert(!JSON.stringify(one('SELECT * FROM member_auth_tokens')).includes(raw));
 assert.equal((await submit(form('verify',{token:raw}))).status,303);
 const member=one('SELECT * FROM members');assert.equal(member.role,'member');assert.equal(member.email,'new@example.test');assert(one('SELECT * FROM member_terms'));
 assert.equal((await submit(form('verify',{token:raw}))).status,400);
 assert.equal((await submit(form('login',{email:'new@example.test',password:'wrong password'}))).status,401);
 const login=await submit(form('login',{email:'NEW@example.test',password:'valid password 123',sonraki:'https://evil.test'}));assert.equal(login.status,303);assert.equal(login.to,'/');assert.equal(readMemberSession(jar.get('arena_member')).member_id,member.id);
});
test('Reset allows an imported account to set a password and invalidates tokens and sessions',async()=>{
 run("INSERT INTO members(id,login,display_name,email,registered_at) VALUES(22,'imported','Imported','imported@example.test',1)");
 const existing=createMemberSession(22);
 const noAccount=await submit(form('forgot',{email:'unknown@example.test'}));const before=sent.length;
 const result=await submit(form('forgot',{email:'imported@example.test'}));assert.deepEqual(result,noAccount);assert.equal(sent.length,before+1);
 const first=sent.at(-1).raw;await submit(form('forgot',{email:'imported@example.test'}));const raw=sent.at(-1).raw;
 assert.equal((await submit(form('reset',{token:first,password:'new password 123'}))).status,400);
 assert.equal((await submit(form('reset',{token:raw,password:'short'}))).status,400);
 assert(readMemberSession(existing));assert.equal((await submit(form('reset',{token:raw,password:'new password 123'}))).status,303);assert.equal(readMemberSession(existing),undefined);
 assert.equal((await submit(form('reset',{token:raw,password:'another password 123'}))).status,400);
 const login=await submit(form('login',{email:'imported@example.test',password:'new password 123',sonraki:'/haberler?sayfa=2#yorumlar'}));assert.equal(login.status,303);assert.equal(login.to,'/haberler?sayfa=2#yorumlar');
 run("UPDATE members SET email='changed@example.test' WHERE id=22");
 assert.equal((await submit(form('login',{email:'changed@example.test',password:'new password 123'}))).status,401);
});
test('Expired links, disabled accounts and changed addresses cannot reset passwords',async()=>{
 await submit(form('forgot',{email:'changed@example.test'}));const raw=sent.at(-1).raw;
 run('UPDATE member_auth_tokens SET expires_at=1');assert.equal((await submit(form('reset',{token:raw,password:'valid password 456'}))).status,400);
 const before=sent.length;run('UPDATE members SET source_active=0 WHERE id=22');await submit(form('forgot',{email:'changed@example.test'}));assert.equal(sent.length,before+1);assert.equal(auth.memberToken(sent.at(-1).raw,'reset'),null);
});
test('Google registration requires verified identity, explicit consent and a unique handle',async()=>{
 assert.equal(auth.beginGoogleSignup({sub:'bad',email:'new@gmail.com',email_verified:false},'/'),null);
 assert.equal(auth.beginGoogleSignup({sub:'bad',email:'external@example.test',email_verified:true},'/'),null);
 const raw=auth.beginGoogleSignup({sub:'new-google',email:'google@gmail.com',email_verified:true},'/hesabim');jar.set('arena_google_signup',raw);
 const values={login:'google-member',display_name:'Google Member'};
 assert.equal((await submit(form('google-register',values))).status,400);
 assert.equal((await submit(form('google-register',{...values,terms:'1',role:'admin'}))).status,303);
 const member=readMemberSession(jar.get('arena_member'));assert.equal(member.role,'member');assert.equal(member.email,'google@gmail.com');assert.equal(auth.googleSignup(raw),undefined);
 assert.equal((await submit(form('google-register',{...values,terms:'1'}))).status,400);
});
test('Rate limits have exact window boundaries and secrets are not retained as keys',()=>{
 assert(auth.limitMemberAuth('test-rate',2,10,100));assert(auth.limitMemberAuth('test-rate',2,10,101));assert(!auth.limitMemberAuth('test-rate',2,10,109));assert(auth.limitMemberAuth('test-rate',2,10,110));
 assert.equal(one("SELECT COUNT(*) n FROM member_auth_limits WHERE key='test-rate'").n,0);
});
test('An in-flight old-password login cannot issue a session after credential replacement',async()=>{
 run('DELETE FROM member_auth_limits');
 const email='race@example.test',oldHash=await auth.hashMemberPassword('old compromised password'),newHash=await auth.hashMemberPassword('owner replacement password');
 run("INSERT INTO members(id,login,display_name,email,registered_at) VALUES(55,'race-member','Race Member',?,1)",email);
 run('INSERT INTO member_credentials VALUES(55,?,?,1)',oldHash,email);
 jar.delete('arena_member');
 const pending=submit(form('login',{email,password:'old compromised password'}));
 // The password KDF has yielded. Model the atomic credential replacement and
 // revocation shared by reset/change while this login still holds the old hash.
 db.exec('BEGIN IMMEDIATE');run('UPDATE member_credentials SET password_hash=? WHERE member_id=55',newHash);run('DELETE FROM member_sessions WHERE member_id=55');db.exec('COMMIT');
 assert.equal((await pending).status,401);assert.equal(jar.has('arena_member'),false);assert.equal(one('SELECT COUNT(*) n FROM member_sessions WHERE member_id=55').n,0);
 assert.equal((await submit(form('login',{email,password:'owner replacement password'}))).status,303);
});
test('Recovery and registration do not expose individual mail delivery failures',async(t)=>{
 t.mock.method(console,'error',()=>{});run('DELETE FROM member_auth_limits');
 const send=()=>{throw new Error('simulated enqueue failure');};
 const attempt=email=>auth.submitMemberEntry(context,form('forgot',{email}),{send,mailReady:true});
 const eligible=await attempt('new@example.test'),unknown=await attempt('absent@example.test'),inactive=await attempt('changed@example.test');
 assert.deepEqual(eligible,unknown);assert.deepEqual(eligible,inactive);assert.equal(eligible.status,503);
 for(const id of [66,67])run('INSERT INTO members(id,login,display_name,email,registered_at) VALUES(?,?,?,?,1)',id,'duplicate'+id,'Duplicate','duplicate@example.test');
 assert.deepEqual(await attempt('duplicate@example.test'),eligible);
 assert.equal((await submit(form('login',{email:'changed@example.test',password:'new password 123'}))).status,401);
 const fresh=signup();fresh.set('login','delivery-test');fresh.set('email','delivery@example.test');
 assert.deepEqual(await auth.submitMemberEntry(context,fresh,{send,mailReady:true}),eligible);
 const existing=signup(),unknownSignup=signup();unknownSignup.set('email','unregistered@example.test');
 const existingResult=await auth.submitMemberEntry(context,existing,{send,mailReady:true});
 assert.deepEqual(await auth.submitMemberEntry(context,unknownSignup,{send,mailReady:true}),existingResult);assert.equal(existingResult.status,409);
});
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
