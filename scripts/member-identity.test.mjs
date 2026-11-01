import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
const directory=mkdtempSync(join(tmpdir(),'arena-member-identity-'));process.env.DATA_DIR=directory;
const {db,one,all,run}=await import('../src/lib/db.mjs');
const {memberIdentityVersion,memberAudit,withMemberWrite}=await import('../src/lib/member-identity.mjs');
const {createMember,updateMember}=await import('../src/lib/create-member.mjs');
const {createMemberSession,readMemberSession}=await import('../src/lib/member-auth.mjs');
const {requestAccountAction,confirmAccountAction,accountAction}=await import('../src/lib/member-account-actions.mjs');
const {submitMemberAccount}=await import('../src/lib/member-account.mjs');
const {submitMemberEntry,hashMemberPassword}=await import('../src/lib/member-credentials.mjs');
const {deleteMember}=await import('../src/lib/delete-content.mjs');
let sequence=0;
function fixture(){
 const number=++sequence,id=createMember({login:'identity'+number,display_name:'Identity '+number,email:'old'+number+'@example.test'}).id;
 const raw=createMemberSession(id),member=readMemberSession(raw),url=new URL('https://arenaturka.com/hesabim');
 const ctx={url,request:new Request(url,{method:'POST',headers:{Origin:url.origin}}),locals:{member},cookies:{delete(){}}};
 const form=(action,extra={})=>{const f=new FormData();for(const [k,v] of Object.entries({action,csrf:member.csrf,version:memberIdentityVersion(id),...extra}))f.set(k,String(v));return f;};
 const edit=()=>({...one('SELECT id,login,display_name,email FROM members WHERE id=?',id),version:memberIdentityVersion(id),group_id:0});
 const sent=[],options={mailReady:true,send:(...args)=>sent.push(args)};
 const request=(action,extra={})=>requestAccountAction(ctx,form('request-'+action,extra),options);
 const confirm=()=>confirmAccountAction(ctx,form('confirm',{token:sent.at(-1)[2],version:accountAction(sent.at(-1)[2],member)?.identity_version}),options);
 return {id,raw,member,ctx,form,edit,sent,options,request,confirm};
}
test('A stale admin form cannot undo two-mailbox verified email or redirect password recovery',async()=>{
 const a=fixture(),password='synthetic password 123';
 run('INSERT INTO member_credentials VALUES(?,?,?,1)',a.id,await hashMemberPassword(password),a.member.email);
 const stale=a.edit(),next='verified'+a.id+'@example.test';
 assert.equal(a.request('email',{email:next}).status,303);assert.equal(a.confirm().status,303);assert.equal(a.confirm().status,303);
 const before=JSON.stringify(memberAudit(a.id));
 const result=updateMember({...stale,display_name:'Only display name changed'},{actor:'admin:fixture'});
 assert.equal(result.status,409);assert.equal(result.conflict,true);assert.equal(JSON.stringify(memberAudit(a.id)),before);
 assert.deepEqual({...one('SELECT m.email,c.verified_email FROM members m JOIN member_credentials c ON c.member_id=m.id WHERE m.id=?',a.id)},{email:next,verified_email:next});
 const jar=new Map([['arena_auth_form','form-secret']]),entry={url:a.ctx.url,request:a.ctx.request,cookies:{get:k=>jar.has(k)?{value:jar.get(k)}:undefined,set:(k,v)=>jar.set(k,v),delete:k=>jar.delete(k)}};
 const f=new FormData();for(const [k,v] of Object.entries({action:'login',csrf:'form-secret',email:next,password}))f.set(k,v);
 assert.equal((await submitMemberEntry(entry,f)).status,303);assert(jar.has('arena_member'));
 f.set('action','forgot');const recipients=[];assert.equal((await submitMemberEntry(entry,f,{mailReady:true,send:email=>recipients.push(email)})).status,303);assert.deepEqual(recipients,[next]);
 assert(memberAudit(a.id).some(event=>event.actor==='member:'+a.id&&event.operation==='account-email'&&event.fields.includes('email')));
});
test('Two editors and missing/malformed versions fail closed without changing identity, sessions, approvals or audit',()=>{
 const a=fixture(),stale=a.edit();assert.equal(a.request('username',{login:'next'+a.id}).status,303);
 assert.equal(updateMember({...a.edit(),display_name:'Winner'},{actor:'admin:fixture'}).saved,true);
 const snapshot=()=>JSON.stringify([one('SELECT * FROM members WHERE id=?',a.id),all('SELECT * FROM member_sessions WHERE member_id=?',a.id),all('SELECT * FROM member_account_actions WHERE member_id=?',a.id),memberAudit(a.id)]);
 const before=snapshot();
 for(const version of [stale.version,undefined,'',0,-1,'1e0','1.0','9007199254740992'])assert.equal(updateMember({...stale,version}).status,409);
 assert.equal(snapshot(),before);assert(readMemberSession(a.raw));
 assert.equal(memberAudit(a.id)[0].actor,'admin:fixture');
});
test('Self profile and pending email/username/closure approvals compare the same captured identity version',async()=>{
 for(const action of ['email','username','close']){
  const a=fixture(),extra=action==='email'?{email:'next'+a.id+'@example.test'}:action==='username'?{login:'next'+a.id}:{understood:'1'};
  assert.equal(a.request(action,extra).status,303);const raw=a.sent[0][2],version=memberIdentityVersion(a.id);
  assert.equal((await submitMemberAccount(a.ctx,a.form('profile',{display_name:'Profile changed'}))).status,303);
  const f=a.form('confirm',{token:raw,version,confirmation:'HESABIMI KAPAT'});
  assert.equal(confirmAccountAction(a.ctx,f,a.options).status,409);assert(accountAction(raw,a.member));assert(readMemberSession(a.raw));
  assert.equal((await submitMemberAccount(a.ctx,a.form('profile',{version,display_name:'Stale profile'}))).status,409);
  assert.equal(requestAccountAction(a.ctx,a.form('request-'+action,{version,...extra}),a.options).status,409);
 }
});
test('Credential, Google, avatar and legacy SQL mutations invalidate editors without logging secrets; no-op updates do not',()=>{
 const a=fixture();let version=memberIdentityVersion(a.id);
 run('UPDATE members SET display_name=display_name WHERE id=?',a.id);assert.equal(memberIdentityVersion(a.id),version);
 const hash='private-password-hash',subject='private-google-subject';
 run('INSERT INTO member_credentials VALUES(?,?,?,1)',a.id,hash,a.member.email);assert(memberIdentityVersion(a.id)>version);version=memberIdentityVersion(a.id);
 run('INSERT INTO google_accounts VALUES(?,?,1)',subject,a.id);assert(memberIdentityVersion(a.id)>version);version=memberIdentityVersion(a.id);
 run('UPDATE members SET role=? WHERE id=?','admin',a.id);assert(memberIdentityVersion(a.id)>version);version=memberIdentityVersion(a.id);
 const mediaId=Number(run("INSERT INTO media(filename,sha256,mime,size,created_at) VALUES('identity-avatar.png','identity-avatar-sha','image/png',1,1)").lastInsertRowid);
 run('INSERT INTO member_avatars VALUES(?,?)',a.id,mediaId);assert(memberIdentityVersion(a.id)>version);
 const audit=JSON.stringify(memberAudit(a.id));for(const secret of [hash,subject,a.member.email,a.member.token_hash,a.member.csrf])assert(!audit.includes(secret));
 for(let i=0;i<110;i++)run('UPDATE members SET display_name=? WHERE id=?','Revision '+i,a.id);
 assert.equal(memberAudit(a.id).length,100);
});
test('Audit failure rolls back the entire mutation and authorization side effects',()=>{
 const a=fixture(),before=a.edit(),audit=JSON.stringify(memberAudit(a.id));
 db.exec("CREATE TRIGGER reject_identity_audit BEFORE INSERT ON member_identity_audit BEGIN SELECT RAISE(ABORT,'fixture failure'); END");
 try{assert.throws(()=>updateMember({...before,email:'changed'+a.id+'@example.test'}),/fixture failure/);}finally{db.exec('DROP TRIGGER reject_identity_audit');}
 assert.deepEqual(a.edit(),before);assert.equal(JSON.stringify(memberAudit(a.id)),audit);assert(readMemberSession(a.raw));assert.equal(one('SELECT count(*) n FROM member_identity_context').n,0);
});
test('Guarded deletion keeps audit and version tombstone; reused IDs reject old forms',()=>{
 const a=fixture();run('INSERT INTO member_credentials VALUES(?,?,?,1)',a.id,'private-hash',a.member.email);
 const stale=a.edit();
 assert.equal(withMemberWrite(a.id,stale.version,'admin:fixture','admin-delete',()=>deleteMember(a.id,0,{transaction:false})).deleted,true);
 assert.equal(memberIdentityVersion(a.id),0);assert.equal(memberAudit(a.id)[0].operation,'admin-delete');
 run('INSERT INTO members(id,login,display_name,email,registered_at) VALUES(?,?,?,?,1)',a.id,'replacement'+a.id,'Replacement','replacement'+a.id+'@example.test');
 assert(memberIdentityVersion(a.id)>stale.version);assert.equal(updateMember(stale).status,409);
});
test('Separate writers serialize version checks: exactly one succeeds',async()=>{
 const a=fixture(),input=a.edit();
 const source=name=>`import {updateMember} from ${JSON.stringify(new URL('../src/lib/create-member.mjs',import.meta.url).href)};import {db} from ${JSON.stringify(new URL('../src/lib/db.mjs',import.meta.url).href)};import {retryDatabaseWrite} from ${JSON.stringify(new URL('../src/lib/database-admission.mjs',import.meta.url).href)};try{console.log(JSON.stringify(await retryDatabaseWrite(()=>updateMember({...${JSON.stringify(input)},display_name:${JSON.stringify(name)}}))))}finally{db.close()}`;
 const write=name=>new Promise((resolve,reject)=>{const child=spawn(process.execPath,['--input-type=module','-e',source(name)],{env:process.env,stdio:['ignore','pipe','pipe']});let out='',err='';child.stdout.on('data',v=>out+=v);child.stderr.on('data',v=>err+=v);child.on('error',reject);child.on('exit',code=>code===0?resolve(JSON.parse(out)):reject(new Error(err)));});
 const results=await Promise.all([write('Writer One'),write('Writer Two')]);assert.equal(results.filter(r=>r.saved).length,1);assert.equal(results.filter(r=>r.status===409).length,1);
});
test.after(()=>{db.close();rmSync(directory,{recursive:true,force:true});});
test('Administrative email replacement never revives a previously verified password when an address is restored',async()=>{
 const a=fixture();run('INSERT INTO member_credentials VALUES(?,?,?,1)',a.id,await hashMemberPassword('synthetic password 123'),a.member.email);
 assert.equal(updateMember({...a.edit(),email:'replacement'+a.id+'@example.test'}).saved,true);assert.equal(one('SELECT * FROM member_credentials WHERE member_id=?',a.id),undefined);
 assert.equal(updateMember({...a.edit(),email:a.member.email}).saved,true);assert.equal(one('SELECT * FROM member_credentials WHERE member_id=?',a.id),undefined);
});
