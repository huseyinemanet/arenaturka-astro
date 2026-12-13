import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,existsSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as pause} from 'node:timers/promises';
const dir=mkdtempSync(join(tmpdir(),'arena-mail-reliability-'));process.env.DATA_DIR=dir;
Object.assign(process.env,{SMTP_HOST:'smtp.example.test',SMTP_USER:'fixture',SMTP_PASSWORD:'fixture',SMTP_FROM:'fixture@example.test',MEMBER_MAIL_QUEUE_KEY:'a'.repeat(64)});
const {db,run,one,all}=await import('../src/lib/db.mjs');
const {submitMemberEntry,memberToken}=await import('../src/lib/member-credentials.mjs');
const {queueMemberEmail,drainMemberMail,retryMemberMail,mailQueueStatus}=await import('../src/lib/member-mail-queue.mjs');
const {digest}=await import('../src/lib/core.mjs');
const {retryDatabaseWrite}=await import('../src/lib/database-admission.mjs');
const now=()=>Math.floor(Date.now()/1000);
run("INSERT INTO members(id,login,display_name,email,registered_at) VALUES(1,'fixture','Fixture','member@example.test',1)");
run("INSERT INTO settings(key,value) VALUES('member_registration_enabled','1') ON CONFLICT(key) DO UPDATE SET value='1'");
const context={request:new Request('https://arenaturka.com/parolami-unuttum',{headers:{Origin:'https://arenaturka.com'}}),url:new URL('https://arenaturka.com/parolami-unuttum'),cookies:{get:()=>({value:'csrf'})}};
const form=(action,email='member@example.test')=>{const f=new FormData();for(const [k,v]of Object.entries({action,csrf:'csrf',email,login:'fresh-member',display_name:'Fresh Member',password:'long fixture password',terms:'1'}))f.set(k,v);return f;};
function reset(){db.exec('DELETE FROM member_mail_outbox;DELETE FROM member_auth_tokens;DELETE FROM member_auth_limits;');}
function enqueue(raw='1'.repeat(64),purpose='reset',email='member@example.test',at=now()){
 run('INSERT INTO member_auth_tokens(token_hash,purpose,member_id,email,payload,expires_at) VALUES(?,?,1,?,\'{}\',?)',digest(raw),purpose,email,at+(purpose==='register'?86400:1800));return queueMemberEmail(email,purpose,raw,{now:at});
}
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
test('A full outbox preserves prior reset and registration tokens; unknown/inactive addresses receive identical failure responses',async()=>{
 reset();const old='1'.repeat(64);enqueue(old);enqueue('2'.repeat(64),'register','register@example.test');
 for(let i=0;i<498;i++)run("INSERT INTO member_mail_outbox(payload,expires_at,available_at) VALUES('{}',?,?)",now()+1800,now()+1800);
 const before=JSON.stringify(all('SELECT * FROM member_auth_tokens ORDER BY token_hash'));
 const known=await submitMemberEntry(context,form('forgot')),unknown=await submitMemberEntry(context,form('forgot','unknown@example.test'));
 assert.equal(known.status,503);assert.deepEqual(known,unknown);assert(memberToken(old,'reset'));assert.equal(JSON.stringify(all('SELECT * FROM member_auth_tokens ORDER BY token_hash')),before);
 const signup=await submitMemberEntry(context,form('register','register@example.test'));assert.equal(signup.status,503);assert.equal(JSON.stringify(all('SELECT * FROM member_auth_tokens ORDER BY token_hash')),before);
 assert.equal(Number(one('SELECT count(*) n FROM member_mail_outbox').n),500);
 run('DELETE FROM member_mail_outbox WHERE id=(SELECT max(id) FROM member_mail_outbox)');
 assert.equal((await submitMemberEntry(context,form('forgot'))).status,303);assert.equal(memberToken(old,'reset'),null);
 assert.equal(Number(one('SELECT count(*) n FROM member_mail_outbox').n),500);
});
test('A failed queue insert rolls back token replacement and never leaks whether an address exists',async()=>{
 reset();const old='1'.repeat(64);enqueue(old);const before=JSON.stringify(all('SELECT * FROM member_auth_tokens'));
 db.exec("CREATE TRIGGER fail_mail_enqueue BEFORE INSERT ON member_mail_outbox BEGIN SELECT RAISE(ABORT,'injected write failure'); END");
 try{const known=await submitMemberEntry(context,form('forgot'));const unknown=await submitMemberEntry(context,form('forgot','absent@example.test'));assert.deepEqual(known,unknown);assert.equal(known.status,503);assert.equal(JSON.stringify(all('SELECT * FROM member_auth_tokens')),before);}finally{db.exec('DROP TRIGGER fail_mail_enqueue');}
});
test('Unknown-address probes commit neither a capability nor an unwanted email',async()=>{
 reset();assert.equal((await submitMemberEntry(context,form('forgot','absent@example.test'))).status,303);assert.equal(Number(one('SELECT count(*) n FROM member_auth_tokens').n),0);assert.equal(Number(one('SELECT count(*) n FROM member_mail_outbox').n),0);
});
test('Failures, bounded automatic retries and manual recovery persist status while invalid or expired links cannot be resent',async()=>{
 reset();const id=enqueue();let at=now();
 for(let i=0;i<5;i++){await drainMemberMail({now:at,deliver:async()=>{throw Error('private provider response');}});at=Number(one('SELECT available_at FROM member_mail_outbox WHERE id=?',id).available_at);}
 assert.equal(one('SELECT status FROM member_mail_outbox WHERE id=?',id).status,'failed');
 const projection=JSON.stringify(mailQueueStatus());assert(!projection.includes('private provider response'));assert(!projection.includes('payload'));assert(!projection.includes('token_hash'));assert(!projection.includes('member@example.test'));
 assert.equal(retryMemberMail(id).saved,true);assert.equal(retryMemberMail(id).status,409);
 let sent=0;await drainMemberMail({deliver:async()=>{sent++;}});assert.equal(sent,1);assert.equal(one('SELECT status FROM member_mail_outbox WHERE id=?',id).status,'sent');assert.equal(one('SELECT payload FROM member_mail_outbox WHERE id=?',id).payload,'');assert.equal(Number(one('SELECT retry_count FROM member_mail_outbox WHERE id=?',id).retry_count),1);
 assert.equal(retryMemberMail(id).status,409);
 const revoked=enqueue('2'.repeat(64));run("UPDATE member_mail_outbox SET status='failed' WHERE id=?",revoked);run('DELETE FROM member_auth_tokens WHERE token_hash=?',digest('2'.repeat(64)));assert.equal(retryMemberMail(revoked).status,409);assert.equal(one('SELECT status FROM member_mail_outbox WHERE id=?',revoked).status,'cancelled');
 const expired=enqueue('3'.repeat(64));run("UPDATE member_mail_outbox SET status='failed',expires_at=? WHERE id=?",now()-1,expired);assert.equal(retryMemberMail(expired).status,409);
});
test('Deadline ordering prevents reset links waiting behind day-long signup work; stale lease owners cannot acknowledge another claim',async()=>{
 reset();const at=now();enqueue('1'.repeat(64),'register','register@example.test',at);enqueue('2'.repeat(64),'reset','reset@example.test',at);
 const sent=[];await drainMemberMail({deliver:async(email,purpose)=>sent.push(purpose)});assert.deepEqual(sent,['reset']);
 const id=Number(one("SELECT id FROM member_mail_outbox WHERE status='pending'").id);
 await drainMemberMail({deliver:async()=>{run("UPDATE member_mail_outbox SET lease_owner='new-owner',lease_until=? WHERE id=?",at+90,id);}});
 assert.equal(one('SELECT status FROM member_mail_outbox WHERE id=?',id).status,'pending');
});
test('A full outbox during account email confirmation preserves the current approval capability',async()=>{
 reset();const {requestAccountAction,confirmAccountAction,accountAction}=await import('../src/lib/member-account-actions.mjs');
 run("INSERT INTO member_sessions VALUES('account-session',1,'account-csrf',0)");
 const ctx={request:new Request('https://arenaturka.com/hesabim',{headers:{Origin:'https://arenaturka.com'}}),url:new URL('https://arenaturka.com/hesabim'),locals:{member:{member_id:1,token_hash:'account-session'}}};
 const f=new FormData();f.set('version',String(one('SELECT version FROM member_identity_versions WHERE member_id=1').version));f.set('action','request-email');f.set('csrf','account-csrf');f.set('email','new@example.test');let raw;
 const result=requestAccountAction(ctx,f,{send:(email,purpose,value,options)=>{raw=value;return queueMemberEmail(email,purpose,value,options);}});assert.equal(result.status,303);assert(accountAction(raw,ctx.locals.member));
 for(let i=0;i<499;i++)run("INSERT INTO member_mail_outbox(payload,expires_at,available_at) VALUES('{}',?,?)",now()+1800,now()+1800);
 f.set('token',raw);assert.equal(confirmAccountAction(ctx,f).status,503);assert(accountAction(raw,ctx.locals.member));assert.equal(Number(one("SELECT count(*) n FROM member_account_actions WHERE stage='new'").n),0);
 const {writeDatabase}=await import('../src/lib/db-write.mjs');
 assert.equal((await writeDatabase(()=>confirmAccountAction(ctx,f,{transaction:false}))).status,503);
 assert(accountAction(raw,ctx.locals.member));assert.equal(Number(one("SELECT count(*) n FROM member_account_actions WHERE stage='new'").n),0);
 run('DELETE FROM member_sessions');run('DELETE FROM member_account_actions');
});
test('A separate mail process survives web independence, excludes another consumer and recovers after SIGKILL without losing the queued capability',async(t)=>{
 reset();const id=enqueue(),marker=join(dir,'mail-attempts'),block=join(dir,'block');writeFileSync(block,'1');
 const source=`import {appendFileSync,existsSync} from 'node:fs';import {setTimeout as pause} from 'node:timers/promises';import {runMailWorker} from ${JSON.stringify(new URL('../src/lib/mail-worker.mjs',import.meta.url).href)};const c=new AbortController();process.on('SIGTERM',()=>c.abort());await runMailWorker({signal:c.signal,deliver:async()=>{appendFileSync(${JSON.stringify(marker)},'attempt\\n');if(existsSync(${JSON.stringify(block)}))await pause(60000,undefined,{signal:c.signal});}});`;
 const start=()=>spawn(process.execPath,['--input-type=module','-e',source],{env:process.env,stdio:['ignore','ignore','pipe']});
 const a=start();let b;
 t.after(async()=>{for(const child of [a,b])if(child&&child.exitCode===null&&child.signalCode===null){child.kill('SIGTERM');await once(child,'exit');}});
 for(let i=0;i<100&&!existsSync(marker);i++)await pause(20);assert(existsSync(marker));
 b=start();await pause(150);assert.equal(readFileSync(marker,'utf8').trim().split('\n').length,1);
 a.kill('SIGKILL');await once(a,'exit');rmSync(block);
 // The surviving worker can briefly hold the writer lock while the fixture expires the killed worker's lease.
 await retryDatabaseWrite(()=>run('UPDATE member_mail_outbox SET lease_until=0 WHERE id=?',id));
 for(let i=0;i<100&&one('SELECT status FROM member_mail_outbox WHERE id=?',id).status!=='sent';i++)await pause(20);
 assert.equal(one('SELECT status FROM member_mail_outbox WHERE id=?',id).status,'sent');assert.equal(readFileSync(marker,'utf8').trim().split('\n').length,2);assert(Number(one('SELECT heartbeat FROM member_mail_worker_state').heartbeat)>Date.now()-20000);
});
test('Real SMTP sockets are interrupted on worker shutdown without sending credentials or a message',async()=>{
 const {createServer}=await import('node:net');const {sendMemberEmail}=await import('../src/lib/member-mail.mjs');
 const server=createServer(socket=>{socket.on('error',()=>{});});server.listen(0,'127.0.0.1');await once(server,'listening');
 const before={SMTP_HOST:process.env.SMTP_HOST,SMTP_PORT:process.env.SMTP_PORT};process.env.SMTP_HOST='127.0.0.1';process.env.SMTP_PORT=String(server.address().port);
 try{const controller=new AbortController();const request=sendMemberEmail('fixture@example.test','reset','1'.repeat(64),{signal:controller.signal});await pause(50);controller.abort();await assert.rejects(request);}
 finally{Object.assign(process.env,before);if(before.SMTP_PORT===undefined)delete process.env.SMTP_PORT;await new Promise(resolve=>server.close(resolve));}
});
