import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-mail-queue-'));process.env.DATA_DIR=dir;
// Configure only after import so no background network worker starts in tests.
const {queueMemberEmail,drainMemberMail}=await import('../src/lib/member-mail-queue.mjs');
const {db,one,run}=await import('../src/lib/db.mjs');
const {digest}=await import('../src/lib/core.mjs');
// Schema is prepared centrally before any feature module runs.
Object.assign(process.env,{SMTP_HOST:'smtp.example.test',SMTP_USER:'test-user',SMTP_PASSWORD:'test-only-smtp-secret',SMTP_FROM:'ArenaTurka <noreply@example.test>',MEMBER_MAIL_QUEUE_KEY:'d'.repeat(64)});
const enqueue=(email,purpose,raw,now)=>{run('INSERT OR REPLACE INTO member_auth_tokens(token_hash,purpose,email,expires_at) VALUES(?,?,?,?)',digest(raw),purpose,email,now+(purpose==='register'?86400:1800));queueMemberEmail(email,purpose,raw,{now});};
test('Durable jobs encrypt raw capabilities and delivery is independent of the request',async()=>{
 const raw='a'.repeat(64);enqueue('member@example.test','reset',raw,100);
 const row=one('SELECT * FROM member_mail_outbox');assert(!JSON.stringify(row).includes(raw));assert(!JSON.stringify(row).includes('member@example.test'));
 let release,started=false;
 const pending=drainMemberMail({now:100,deliver:async(email,purpose,value)=>{assert.equal(value,raw);assert.equal(email,'member@example.test');assert.equal(purpose,'reset');started=true;await new Promise(resolve=>release=resolve);}});
 assert(started);assert(one('SELECT * FROM member_mail_outbox'));
 // The caller already enqueued and returned while transport remains pending.
 release();await pending;assert.equal(one("SELECT COUNT(*) n FROM member_mail_outbox WHERE status='pending'").n,0);
});
test('Delivery failures are retained for retry without leaking details',async(t)=>{
 t.mock.method(console,'error',()=>{});
 enqueue('member@example.test','register','b'.repeat(64),200);
 await drainMemberMail({now:200,deliver:async()=>{throw new Error('private transport details');}});
 const row=one("SELECT * FROM member_mail_outbox WHERE status='pending'");assert.equal(row.attempts,1);assert.equal(row.available_at,260);assert.equal(row.status,'pending');assert.equal(row.error_code,'delivery-failed');assert(!JSON.stringify(row).includes('private transport details'));
 let attempts=0;await drainMemberMail({now:259,deliver:async()=>attempts++});assert.equal(attempts,0);
 await drainMemberMail({now:260,deliver:async()=>attempts++});assert.equal(attempts,1);assert.equal(one("SELECT COUNT(*) n FROM member_mail_outbox WHERE status='pending'").n,0);
 enqueue('expired@example.test','reset','c'.repeat(64),1);await drainMemberMail({now:1801,deliver:async()=>attempts++});assert.equal(attempts,1);
});
test('Revoked links never send and SMTP password rotation preserves pending jobs',async()=>{
 enqueue('revoked@example.test','reset','e'.repeat(64),2000);run('DELETE FROM member_auth_tokens WHERE token_hash=?',digest('e'.repeat(64)));
 let delivered=0;await drainMemberMail({now:2000,deliver:async()=>delivered++});assert.equal(delivered,0);
 enqueue('stable@example.test','reset','f'.repeat(64),2000);process.env.SMTP_PASSWORD='rotated-test-only-password';
 run('UPDATE member_mail_outbox SET lease_until=2090');
 await drainMemberMail({now:2089,deliver:async()=>delivered++});assert.equal(delivered,0);
 await drainMemberMail({now:2090,deliver:async()=>delivered++});assert.equal(delivered,1);
});
test('Ciphertext tampering never reaches transport and retries terminate',async(t)=>{
 t.mock.method(console,'error',()=>{});enqueue('tampered@example.test','register','1'.repeat(64),3000);
 const row=one("SELECT * FROM member_mail_outbox WHERE status='pending'"),payload=JSON.parse(row.payload);payload.tag=Buffer.alloc(16).toString('base64');run('UPDATE member_mail_outbox SET payload=?',JSON.stringify(payload));
 let delivered=0,now=3000;
 for(let i=1;i<=5;i++){
  await drainMemberMail({now,deliver:async()=>delivered++});
  const current=one('SELECT * FROM member_mail_outbox WHERE id=?',row.id);assert.equal(current.attempts,i);now=Number(current.available_at);
 }
 assert.equal(delivered,0);assert.equal(one('SELECT status FROM member_mail_outbox WHERE id=?',row.id).status,'failed');
});
test('Account mail stages validate the current session, snapshot and recipient before delivery',async()=>{
 run('DELETE FROM member_mail_outbox');run("INSERT INTO members(id,login,display_name,email,registered_at) VALUES(1,'queueuser','Queue User','old@example.test',1)");
 run("INSERT INTO member_sessions VALUES('session',1,'csrf',10000)");
 const raw='2'.repeat(64);run("INSERT INTO member_account_actions VALUES(?,1,'session','email','current','old@example.test','queueuser','new@example.test',10000)",digest(raw));
 run('INSERT INTO member_action_versions VALUES(?,?)',digest(raw),one('SELECT version FROM member_identity_versions WHERE member_id=1').version);
 queueMemberEmail('old@example.test','account-current',raw,{now:4000});let sent=0;
 await drainMemberMail({now:4000,deliver:async(email,purpose)=>{assert.equal(email,'old@example.test');assert.equal(purpose,'account-current');sent++;}});assert.equal(sent,1);
 run("UPDATE member_account_actions SET stage='new'");queueMemberEmail('old@example.test','account-new',raw,{now:4001});await drainMemberMail({now:4001,deliver:async()=>sent++});assert.equal(sent,1);
 queueMemberEmail('new@example.test','account-new',raw,{now:4002});await drainMemberMail({now:4002,deliver:async()=>sent++});assert.equal(sent,2);
 queueMemberEmail('new@example.test','account-new',raw,{now:4003});run('DELETE FROM member_sessions WHERE member_id=1');await drainMemberMail({now:4003,deliver:async()=>sent++});assert.equal(sent,2);
});
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
