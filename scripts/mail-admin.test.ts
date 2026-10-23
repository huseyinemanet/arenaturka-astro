import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-mail-admin-'));process.env.DATA_DIR=dir;
Object.assign(process.env,{SMTP_HOST:'smtp.example.test',SMTP_USER:'fixture',SMTP_PASSWORD:'fixture',SMTP_FROM:'fixture@example.test',MEMBER_MAIL_QUEUE_KEY:'a'.repeat(64)});
const {db,run,one}=await import('../src/lib/db.mjs');
const {queueMemberEmail}=await import('../src/lib/member-mail-queue.mjs');
const {digest}=await import('../src/lib/core.mjs');const {POST}=await import('../src/pages/api/manage.ts');
function reset(){db.exec('DELETE FROM member_mail_outbox;DELETE FROM member_auth_tokens;');}
function enqueue(){const raw='1'.repeat(64);run("INSERT INTO member_auth_tokens(token_hash,purpose,email,expires_at) VALUES(?,'reset','member@example.test',?)",digest(raw),Math.floor(Date.now()/1000)+1800);return queueMemberEmail('member@example.test','reset',raw);}
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
test('Administrator retry requires session and CSRF; no provider payload is exposed',async()=>{
 reset();const id=enqueue();run("UPDATE member_mail_outbox SET status='failed' WHERE id=?",id);
 const send=(admin,csrf)=>{const f=new FormData();f.set('action','retry-member-mail');f.set('id',String(id));f.set('csrf',csrf);return POST({request:new Request('https://arenaturka.com/api/manage',{method:'POST',body:f,headers:{Accept:'application/json'}}),locals:{admin},redirect:(url,status)=>new Response(null,{status,headers:{Location:url}})});};
 const admin={admin_id:1,username:'fixture',token_hash:'fixture',expires_at:4102444800,csrf:'valid'};
 assert.equal((await send(null,'valid')).status,403);assert.equal((await send(admin,'wrong')).status,403);assert.equal((await send(admin,'valid')).status,200);assert.equal(one('SELECT status FROM member_mail_outbox WHERE id=?',id).status,'pending');
});

test('Contact queue retry requires administrator session and CSRF',async()=>{
 const {enqueueContact}=await import('../src/lib/contact-mail.mjs');const {writeDatabase}=await import('../src/lib/db-write.mjs');
 const queued=await writeDatabase(()=>enqueueContact({topic:'news',name:'Fixture',email:'contact@example.test',message:'Synthetic administrator retry message.'},'admin-test','192.0.2.1'));const id=queued.id;run("UPDATE contact_mail_outbox SET status='failed' WHERE id=?",id);
 const send=(admin,csrf)=>{const f=new FormData();f.set('action','retry-contact-mail');f.set('id',String(id));f.set('csrf',csrf);return POST({request:new Request('https://arenaturka.com/api/manage',{method:'POST',body:f,headers:{Accept:'application/json'}}),locals:{admin},redirect:(url,status)=>new Response(null,{status,headers:{Location:url}})});};
 const admin={admin_id:1,username:'fixture',token_hash:'fixture',expires_at:4102444800,csrf:'valid'};
 assert.equal((await send(null,'valid')).status,403);assert.equal((await send(admin,'wrong')).status,403);assert.equal(one('SELECT status FROM contact_mail_outbox WHERE id=?',id).status,'failed');assert.equal((await send(admin,'valid')).status,200);assert.equal(one('SELECT status FROM contact_mail_outbox WHERE id=?',id).status,'pending');
});
