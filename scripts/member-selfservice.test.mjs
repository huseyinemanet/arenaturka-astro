import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-selfservice-'));process.env.DATA_DIR=dir;
const {db,run,one}=await import('../src/lib/db.mjs');
const {createMemberSession,readMemberSession,memberForGoogle}=await import('../src/lib/member-auth.mjs');
const {requestAccountAction,confirmAccountAction,accountAction}=await import('../src/lib/member-account-actions.mjs');
const {submitMemberAccount}=await import('../src/lib/member-account.mjs');
const {hashMemberPassword,submitMemberEntry}=await import('../src/lib/member-credentials.mjs');
const {digest}=await import('../src/lib/core.mjs');
let count=0;
function fixture(role='member'){
 const id=++count;run('INSERT INTO members(id,login,display_name,email,registered_at,role) VALUES(?,?,?,?,1,?)',id,'original'+id,'Person '+id,'original'+id+'@gmail.com',role);
 const raw=createMemberSession(id),member=readMemberSession(raw),deleted=[];
 const ctx={url:new URL('https://arenaturka.com/hesabim/onay'),request:new Request('https://arenaturka.com/hesabim/onay',{method:'POST',headers:{Origin:'https://arenaturka.com'}}),locals:{member},cookies:{delete:(...args)=>deleted.push(args)}};
 const form=(action,extra={})=>{const f=new FormData();for(const [k,v] of Object.entries({action,csrf:member.csrf,version:one('SELECT version FROM member_identity_versions WHERE member_id=?',id).version,...extra}))f.set(k,v);return f;};
 const sent=[],options={mailReady:true,send:(...args)=>sent.push(args)};
 const request=(action,extra={})=>requestAccountAction(ctx,form('request-'+action,extra),options);
 const confirm=(extra={})=>confirmAccountAction(ctx,form('confirm',{token:sent.at(-1)?.[2],...extra}),options);
 return {id,raw,member,ctx,form,sent,options,request,confirm,deleted};
}
test('Sensitive requests require current session, exact Origin and CSRF; IDs cannot select another member',()=>{
 const a=fixture(),b=fixture();
 for(const action of ['email','username','close']){
  const f=a.form('request-'+action,{email:'new@example.com',login:'validname',understood:'1'});
  assert.equal(requestAccountAction({...a.ctx,locals:{member:null}},f,a.options).status,403);
  assert.equal(requestAccountAction({...a.ctx,request:new Request(a.ctx.url,{headers:{Origin:'https://evil.example'}})},f,a.options).status,403);
  f.set('csrf','wrong');assert.equal(requestAccountAction(a.ctx,f,a.options).status,403);
 }
 assert.equal(a.request('username',{login:'newname'+a.id,id:String(b.id),role:'admin'}).status,303);
 assert.equal(accountAction(a.sent[0][2],b.member),null);
 assert.equal(a.confirm().status,303);assert.equal(one('SELECT login FROM members WHERE id=?',a.id).login,'newname'+a.id);assert.equal(one('SELECT login FROM members WHERE id=?',b.id).login,b.member.login);
});
test('Username confirmation preserves historical ownership and revokes all sessions/tokens',()=>{
 const a=fixture(),other=createMemberSession(a.id);run("INSERT INTO member_auth_tokens VALUES(?,'reset',?,?, '{}',?)",digest('a'.repeat(64)),a.id,a.member.email,Math.floor(Date.now()/1000)+300);
 a.request('username',{login:'renamed'+a.id});const raw=a.sent[0][2];assert.equal(one('SELECT login FROM members WHERE id=?',a.id).login,a.member.login);
 assert.equal(a.confirm().status,303);assert.equal(one('SELECT member_id FROM member_login_history WHERE login=?',a.member.login).member_id,a.id);
 assert.equal(readMemberSession(a.raw),undefined);assert.equal(readMemberSession(other),undefined);assert.equal(one('SELECT * FROM member_auth_tokens WHERE member_id=?',a.id),undefined);assert.equal(accountAction(raw,a.member),null);
 const b=fixture();b.request('username',{login:a.member.login});assert.equal(b.confirm().status,409);
});
test('Username collision is rechecked on confirmation and invalid names rejected',()=>{
 const a=fixture(),b=fixture();for(const login of ['x','with space','../name','üye123',a.member.login.toUpperCase()])assert.equal(a.request('username',{login}).status,400);
 // Fresh account to avoid intentionally triggered rate limit.
 const c=fixture();c.request('username',{login:'racewinner'});run('UPDATE members SET login=? WHERE id=?','racewinner',b.id);assert.equal(c.confirm().status,409);assert(readMemberSession(c.raw));
});
test('Email change requires old mailbox then new mailbox, stays bound to initiating session and unlinks Google',async()=>{
 const a=fixture(),other=createMemberSession(a.id);run('INSERT INTO google_accounts VALUES(?,?,1)','google'+a.id,a.id);run('INSERT INTO member_credentials VALUES(?,?,?,1)',a.id,await hashMemberPassword('original password 123'),a.member.email);
 assert.equal(a.request('email',{email:' NEW.Address@example.com '}).status,303);const first=a.sent[0][2];
 assert.equal(a.sent[0][0],a.member.email);assert.equal(accountAction(first,readMemberSession(other)),null);assert.equal(a.confirm().status,303);
 assert.equal(a.sent[1][0],'new.address@example.com');assert.equal(a.sent[1][1],'account-new');assert.equal(accountAction(first,a.member),null);assert.equal(one('SELECT email FROM members WHERE id=?',a.id).email,a.member.email);
 assert.equal(a.confirm().status,303);assert.equal(one('SELECT email FROM members WHERE id=?',a.id).email,'new.address@example.com');assert.equal(one('SELECT verified_email FROM member_credentials WHERE member_id=?',a.id).verified_email,'new.address@example.com');assert.equal(one('SELECT * FROM google_accounts WHERE member_id=?',a.id),undefined);assert.equal(readMemberSession(other),undefined);
 assert.notEqual(memberForGoogle({sub:'google'+a.id,email:a.member.email,email_verified:true})?.id,a.id);
});
test('Google-only member can change email and request initial password at the new address',async()=>{
 const a=fixture();run('INSERT INTO google_accounts VALUES(?,?,1)','onlygoogle'+a.id,a.id);a.request('email',{email:'google-only-new@example.com'});a.confirm();assert.equal(a.confirm().status,303);
 const f=new FormData();for(const [k,v] of Object.entries({csrf:'b'.repeat(64),action:'forgot',email:'google-only-new@example.com'}))f.set(k,v);
 const mails=[];assert.equal((await submitMemberEntry({...a.ctx,cookies:{get:()=>({value:'b'.repeat(64)})}},f,{mailReady:true,send:(...args)=>mails.push(args)})).status,303);assert.equal(mails[0][0],'google-only-new@example.com');
});
test('Email already occupied at final confirmation cannot overwrite another account',()=>{
 const a=fixture(),b=fixture();a.request('email',{email:b.member.email});a.confirm();assert.equal(a.confirm().status,409);assert.equal(one('SELECT email FROM members WHERE id=?',a.id).email,a.member.email);assert(readMemberSession(a.raw));
});
test('Resend, cancellation, expiry and session revocation invalidate capabilities',async()=>{
 const a=fixture();a.request('username',{login:'changedone'});const old=a.sent[0][2];a.request('username',{login:'changedtwo'});assert.equal(accountAction(old,a.member),null);
 let raw=a.sent.at(-1)[2];run('UPDATE member_account_actions SET expires_at=1 WHERE token_hash=?',digest(raw));assert.equal(a.confirm().status,400);
 a.request('username',{login:'changedthree'});raw=a.sent.at(-1)[2];assert.equal((await submitMemberAccount(a.ctx,a.form('cancel-actions'))).status,303);assert.equal(accountAction(raw,a.member),null);
 a.request('username',{login:'changedfour'});run('DELETE FROM member_sessions WHERE token_hash=?',a.member.token_hash);assert.equal(a.confirm().status,403);assert.equal(a.request('close',{understood:'1'}).status,403);
});
test('Delivery/queue failure rolls back the request without invalidating a previous usable token',()=>{
 const a=fixture();a.request('username',{login:'beforefailure'});const raw=a.sent[0][2];assert.equal(requestAccountAction(a.ctx,a.form('request-username',{login:'afterfailure'}),{mailReady:true,send:()=>{throw Error('queue full');}}).status,503);assert(accountAction(raw,a.member));
});
test('Close requires explicit confirmation, anonymizes attribution and disables all login methods while preserving content',async()=>{
 const a=fixture();run('INSERT INTO categories(id,name,slug) VALUES(1,?,?)','Test','test');run("INSERT INTO posts(id,title,slug,content,category_id,author_id,created_at,updated_at) VALUES(1,'Post','post','Keep content',1,?,1,1)",a.id);run("INSERT INTO comments(id,post_id,author_id,author_name,content,created_at) VALUES(1,1,?,?,'Keep comment',1)",a.id,a.member.display_name);run("INSERT INTO guest_comments(id,post_id,member_id,author_name,author_email,content,created_at,request_hash) VALUES(1,1,?,?,?,'Keep newer comment',1,'hash')",a.id,a.member.display_name,a.member.email);
 run('INSERT INTO google_accounts VALUES(?,?,1)','closinggoogle',a.id);run('INSERT INTO member_credentials VALUES(?,?,?,1)',a.id,await hashMemberPassword('close password 123'),a.member.email);
 assert.equal(a.request('close').status,400);assert.equal(a.request('close',{understood:'1'}).status,303);assert.equal(a.confirm().status,400);assert.equal(a.confirm({confirmation:'HESABIMI KAPAT'}).status,303);
 const m=one('SELECT * FROM members WHERE id=?',a.id);assert.equal(m.source_active,0);assert.equal(m.email,'');assert.equal(m.display_name,'Kapatılmış hesap');assert.equal(m.role,'member');assert.equal(readMemberSession(a.raw),undefined);assert.equal(one('SELECT * FROM member_credentials WHERE member_id=?',a.id),undefined);assert.equal(one('SELECT * FROM google_accounts WHERE member_id=?',a.id),undefined);
 assert.equal(one('SELECT content FROM posts WHERE id=1').content,'Keep content');assert.equal(one('SELECT author_name FROM comments WHERE id=1').author_name,'Kapatılmış hesap');assert.equal(one('SELECT author_email FROM guest_comments WHERE id=1').author_email,'');assert.equal(one('PRAGMA foreign_key_check'),undefined);
});
test('Last active administrator cannot close, but another active administrator permits closure',()=>{
 const a=fixture('admin');a.request('close',{understood:'1'});assert.equal(a.confirm({confirmation:'HESABIMI KAPAT'}).status,409);assert(readMemberSession(a.raw));fixture('admin');assert.equal(a.confirm({confirmation:'HESABIMI KAPAT'}).status,303);
});
test('Account snapshots cannot survive a concurrent password reset or email/username modification',()=>{
 const a=fixture();a.request('username',{login:'outdatedname'});run('UPDATE members SET email=? WHERE id=?','concurrent@example.com',a.id);assert.equal(a.confirm().status,400);
});
test('Confirmation enforces CSRF, origin, session binding and server-side expiry',()=>{
 const a=fixture();a.request('username',{login:'csrfchecked'});const raw=a.sent[0][2];
 assert.equal(confirmAccountAction(a.ctx,a.form('confirm',{token:raw,csrf:'wrong'}),a.options).status,403);
 assert.equal(confirmAccountAction({...a.ctx,request:new Request(a.ctx.url,{headers:{Origin:'https://external.example'}})},a.form('confirm',{token:raw}),a.options).status,403);
 assert.equal(confirmAccountAction(a.ctx,a.form('confirm',{token:raw}),{...a.options,now:Math.floor(Date.now()/1000)+1801}).status,400);
 assert.equal(one('SELECT login FROM members WHERE id=?',a.id).login,a.member.login);
});
test('Old profile links redirect once to the current username and stop redirecting after closure',async()=>{
 const a=fixture();a.request('username',{login:'profilealias'});a.confirm();
 const {legacyPath}=await import('../src/lib/public-routes.mjs');
 assert.equal(legacyPath(new URL('https://arenaturka.com/profil/'+a.member.login)),'/profil/profilealias');
 assert.equal(legacyPath(new URL('https://arenaturka.com/profil/'+a.member.login+'/sayfa/2')),'/profil/profilealias/sayfa/2');
 run('UPDATE members SET source_active=0 WHERE id=?',a.id);assert.equal(legacyPath(new URL('https://arenaturka.com/profil/'+a.member.login)),null);
});
test('Historical usernames cannot be claimed through email or Google registration',async()=>{
 const a=fixture();run('INSERT INTO member_login_history VALUES(?,?)','reservedoldname',a.id);run("INSERT OR REPLACE INTO settings VALUES('member_registration_enabled','1')");
 const {beginGoogleSignup}=await import('../src/lib/member-credentials.mjs');const raw=beginGoogleSignup({email:'unuseduser@gmail.com',email_verified:true,sub:'reserved-google'},'/');
 const ctx={...a.ctx,cookies:{get:name=>({value:name==='arena_google_signup'?raw:'c'.repeat(64)})}};
 const f=new FormData();for(const [k,v] of Object.entries({action:'google-register',csrf:'c'.repeat(64),login:'reservedoldname',display_name:'New Person',terms:'1'}))f.set(k,v);
 assert.equal((await submitMemberEntry(ctx,f,{mailReady:true,send:()=>{}})).status,409);
 f.set('action','register');f.set('email','unusedemail@example.com');f.set('password','long enough password');assert.equal((await submitMemberEntry(ctx,f,{mailReady:true,send:()=>{}})).status,409);
});
test('Sensitive request throttling and unavailable transport cannot create a capability',()=>{
 const a=fixture();assert.equal(requestAccountAction(a.ctx,a.form('request-email',{email:'new@example.com'}),{mailReady:false}).status,503);
 for(let i=0;i<4;i++)assert.equal(a.request('username',{login:'throttled'+i}).status,303);
 assert.equal(a.request('username',{login:'throttledlast'}).status,429);
});
test('Password change cannot finish after its initiating session was revoked',async()=>{
 const a=fixture();run('INSERT INTO member_credentials VALUES(?,?,?,1)',a.id,await hashMemberPassword('before race password'),a.member.email);
 const attempt=submitMemberAccount(a.ctx,a.form('password',{current_password:'before race password',password:'after race password'}));
 run('DELETE FROM member_sessions WHERE token_hash=?',a.member.token_hash);
 assert.equal((await attempt).status,403);
 const {checkMemberPassword}=await import('../src/lib/member-credentials.mjs');assert(await checkMemberPassword('before race password',one('SELECT password_hash FROM member_credentials WHERE member_id=?',a.id).password_hash));
});
test('Queued session revocation cannot act after the initiating session is revoked',async()=>{
 const a=fixture(),other=createMemberSession(a.id);
 const pending=submitMemberAccount(a.ctx,a.form('revoke-others'));
 run('DELETE FROM member_sessions WHERE token_hash=?',a.member.token_hash);
 assert.equal((await pending).status,403);
 assert(readMemberSession(other));
});
test('Queued cancellation cannot erase approvals after the initiating session is revoked',async()=>{
 const a=fixture(),other=createMemberSession(a.id),owner=readMemberSession(other);
 const pending=submitMemberAccount(a.ctx,a.form('cancel-actions'));
 run('DELETE FROM member_sessions WHERE token_hash=?',a.member.token_hash);
 const ownerContext={...a.ctx,locals:{member:owner}},ownerForm=a.form('request-username',{csrf:owner.csrf,login:'safe-new-name'});
 assert.equal(requestAccountAction(ownerContext,ownerForm,a.options).status,303);
 const capability=a.sent.at(-1)[2];assert(accountAction(capability,owner));
 assert.equal((await pending).status,403);
 assert(accountAction(capability,owner));
});
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
