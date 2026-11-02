import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-recovery-page-'));
process.env.DATA_DIR=dir;
process.env.MEMBER_MAIL_QUEUE_KEY='a'.repeat(64);
process.env.MEMBER_MAIL_AVAILABLE='1';
const {db,run,one}=await import('../src/lib/db.mjs');
const {loadMemberEntry}=await import('../src/lib/member-entry-page.mjs');
const {createMemberSession,readMemberSession}=await import('../src/lib/member-auth.mjs');
const {memberToken,submitMemberEntry}=await import('../src/lib/member-credentials.mjs');
const {drainMemberMail}=await import('../src/lib/member-mail-queue.mjs');
const csrf='b'.repeat(64),cookies={get:()=>({value:csrf})};
function context(path,member,form){
 const url=new URL(path,'https://arenaturka.com');
 return {url,cookies,locals:{member},response:{headers:new Headers()},request:new Request(url,form?{method:'POST',headers:{Origin:url.origin},body:form}:{})};
}
function form(action,values){const f=new FormData();for(const [k,v] of Object.entries({action,csrf,...values}))f.set(k,v);return f;}
test('Signed-in passwordless member sees recovery confirmation and queued link sets first password',async()=>{
 run("INSERT INTO members(id,login,display_name,email,registered_at) VALUES(1,'recovery','Recovery','recovery@example.test',1)");
 const session=createMemberSession(1),member=readMemberSession(session);
 assert.equal(one('SELECT * FROM member_credentials WHERE member_id=1'),undefined);
 const result=await loadMemberEntry(context('/parolami-unuttum',member,form('forgot',{email:'recovery@example.test'})),'forgot');
 assert.equal(result.redirect,'/parolami-unuttum?durum=eposta');
 const page=await loadMemberEntry(context(result.redirect,member),'forgot');
 assert.equal(page.redirect,undefined);assert.match(page.notice,/sıraya aldık/);assert.match(page.notice,/30 dakika/);
 assert.equal(one("SELECT count(*) n FROM member_mail_outbox WHERE status='pending'").n,1);
 let link;
 await drainMemberMail({deliver:async(email,purpose,raw)=>{assert.equal(email,'recovery@example.test');assert.equal(purpose,'reset');link=raw;}});
 assert(link);assert(memberToken(link,'reset'));assert.equal(one('SELECT status FROM member_mail_outbox').status,'sent');
 const reset=form('reset',{token:link,password:'new recovery password 123'});
 assert.equal((await submitMemberEntry(context('/parola-sifirla',member,reset),reset)).status,303);
 assert(one('SELECT * FROM member_credentials WHERE member_id=1'));assert.equal(readMemberSession(session),undefined);assert.equal(memberToken(link,'reset'),null);
});
test('Anonymous and unknown-address submissions share the visible confirmation without unwanted mail',async()=>{
 const before=one('SELECT count(*) n FROM member_mail_outbox').n;
 const result=await loadMemberEntry(context('/parolami-unuttum',undefined,form('forgot',{email:'absent@example.test'})),'forgot');
 assert.equal(result.redirect,'/parolami-unuttum?durum=eposta');
 const page=await loadMemberEntry(context(result.redirect),'forgot');assert.equal(page.redirect,undefined);assert.match(page.notice,/sıraya aldık/);
 assert.equal(one('SELECT count(*) n FROM member_mail_outbox').n,before);
});
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
