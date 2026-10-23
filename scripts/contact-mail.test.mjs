import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
const dir=mkdtempSync(join(tmpdir(),'arena-contact-'));process.env.DATA_DIR=dir;
Object.assign(process.env,{SMTP_HOST:'smtp.example.test',SMTP_USER:'fixture',SMTP_PASSWORD:'fixture',SMTP_FROM:'fixture@example.test',MEMBER_MAIL_QUEUE_KEY:'a'.repeat(64)});
const {db,one,all,run}=await import('../src/lib/db.mjs');
const {writeDatabase}=await import('../src/lib/db-write.mjs');
const {enqueueContact,validateContact,contactEmail,drainContactMail,contactQueueStatus,retryContactMail}=await import('../src/lib/contact-mail.mjs');
const {contactToken,validContactToken,submitContact,contactPageState}=await import('../src/lib/contact-form.mjs');
const now=()=>Math.floor(Date.now()/1000),browser='b'.repeat(64);
const message={topic:'news',name:'Test Reader',email:'reader@example.test',message:'Synthetic isolated contact message, no production delivery.'};
function cookies(){const values=new Map([['arena_contact',browser]]);return {values,get:name=>values.has(name)?{value:values.get(name)}:undefined,set:(name,value)=>values.set(name,value),delete:name=>values.delete(name)};}
function context(fields={},headers={},jar=cookies()) {const url=new URL('https://arenaturka.com/iletisim');return {url,cookies:jar,request:new Request(url,{method:'POST',headers:{Origin:url.origin,'Content-Type':'application/x-www-form-urlencoded','X-Real-IP':'192.0.2.1',...headers},body:new URLSearchParams({...message,csrf:contactToken(browser,now()-4),company_website:'',...fields})})};}
function reset(){db.exec('DELETE FROM contact_mail_outbox;DELETE FROM contact_form_limits;');}
const enqueue=(token='token',ip='192.0.2.1',value=message,at=now())=>writeDatabase(()=>enqueueContact(value,token,ip,at));
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
test('Signed form tokens are browser bound, time limited and reject immediate automated submissions',()=>{
 const token=contactToken(browser,now()-4);assert(validContactToken(token,browser));assert(!validContactToken(token,'c'.repeat(64)));assert(!validContactToken(token+'0',browser));assert(!validContactToken(contactToken(browser),browser));assert(!validContactToken(contactToken(browser,now()-3601),browser));assert(!validContactToken(contactToken(browser,now()+20),browser));
});
test('Origin, CSRF, honeypot, unknown fields, duplicate fields and body size fail closed without enqueue',async()=>{
 reset();for(const [fields,headers,status]of [[{}, {Origin:'https://evil.example'},403],[{}, {'Sec-Fetch-Site':'cross-site'},403],[{csrf:'wrong'},{},403],[{company_website:'spam'},{},422],[{to:'victim@example.test'},{},400],[{message:'x'.repeat(65537)},{},413],[{}, {'Content-Type':'multipart/form-data'},415]])assert.equal((await submitContact(context(fields,headers))).status,status);
 const ctx=context();ctx.request=new Request(ctx.url,{method:'POST',headers:{Origin:ctx.url.origin,'Content-Type':'application/x-www-form-urlencoded'},body:'name=a&name=b'});assert.equal((await submitContact(ctx)).status,400);
 const ctx2=context();ctx2.request=new Request(ctx2.url,{method:'POST',headers:{Origin:ctx2.url.origin,'Content-Type':'application/x-www-form-urlencoded'},body:new ReadableStream({start(controller){controller.enqueue(new Uint8Array(65537));controller.close();}}),duplex:'half'});assert.equal((await submitContact(ctx2)).status,413);
 assert.equal(one('SELECT count(*) n FROM contact_mail_outbox').n,0);
});
test('Header injection, malformed addresses, invalid topics and excessive fields are rejected; HTML remains plain text',()=>{
 for(const fields of [{name:'Name\r\nBcc: victim@example.test'},{email:'a@example.test\r\nBcc:x@example.test'},{email:'a@example.test,b@example.test'},{topic:'__proto__'},{message:'tiny'},{message:'x'.repeat(5001)}])assert(Object.keys(validateContact({...message,...fields}).errors).length);
 const email=contactEmail({...message,message:'<script>alert(1)</script> Plain text message'},1);assert.equal(email.to,'arenaturka@gmail.com');assert.deepEqual(email.replyTo,{name:message.name,address:message.email});assert.equal(email.html,undefined);assert.equal(email.attachments,undefined);assert(email.text.includes('<script>'));assert(!Object.hasOwn(email,'from'));assert(!Object.hasOwn(email,'cc'));
});
test('Successful submission encrypts PII, uses signed success notice and makes retries idempotent',async()=>{
 reset();const jar=cookies(),ctx=context({}, {},jar),body=await ctx.request.clone().text();assert.equal((await submitContact(ctx)).status,303);
 const row=one('SELECT * FROM contact_mail_outbox');for(const value of Object.values(message))assert(!row.payload.includes(value));assert(row.payload.includes('tag'));assert.equal(row.status,'pending');
 assert(contactPageState(jar).received);assert(!contactPageState(jar).received);jar.set('arena_contact_notice',now()+'.'+'0'.repeat(64));assert(!contactPageState(jar).received);
 const replay=context();replay.request=new Request(replay.url,{method:'POST',headers:{Origin:replay.url.origin,'Content-Type':'application/x-www-form-urlencoded'},body});assert.equal((await submitContact(replay)).status,303);assert.equal(one('SELECT count(*) n FROM contact_mail_outbox').n,1);
 const changed=context();changed.request=new Request(changed.url,{method:'POST',headers:{Origin:changed.url.origin,'Content-Type':'application/x-www-form-urlencoded'},body:body.replace('Test+Reader','Other+Reader')});assert.equal((await submitContact(changed)).status,409);
});
test('Rate limits and capacity are atomic and independent from member mail',async()=>{
 reset();for(let i=0;i<3;i++)assert((await enqueue('email'+i)).accepted);assert.equal((await enqueue('email4')).status,429);assert.equal(one('SELECT count(*) n FROM contact_mail_outbox').n,3);
 reset();for(let i=0;i<5;i++)assert((await enqueue('ip'+i,'192.0.2.1',{...message,email:`reader${i}@example.test`})).accepted);assert.equal((await enqueue('ip6','192.0.2.1',{...message,email:'six@example.test'})).status,429);
 reset();const at=now();for(let i=0;i<30;i++)assert((await enqueue('global'+i,'ip'+i,{...message,email:`g${i}@example.test`},at)).accepted);assert.equal((await enqueue('global31','new',{...message,email:'new@example.test'},at)).status,429);
 reset();for(let i=0;i<50;i++)run("INSERT INTO contact_mail_outbox(token_hash,message_hash,payload,created_at,updated_at,expires_at,available_at) VALUES(?,?,'{}',?,?,?,?)",'fixture'+i,'hash',at,at,at+3600,at);assert.equal((await enqueue('full')).status,503);assert.equal(one('SELECT count(*) n FROM contact_form_limits').n,0);
 reset();db.exec("CREATE TRIGGER fail_contact BEFORE INSERT ON contact_mail_outbox BEGIN SELECT RAISE(ABORT,'fixture'); END");try{assert.equal((await submitContact(context())).status,503);assert.equal(one('SELECT count(*) n FROM contact_form_limits').n,0);}finally{db.exec('DROP TRIGGER fail_contact');}
 const before=one('SELECT count(*) n FROM member_mail_outbox').n;assert((await enqueue()).accepted);assert.equal(one('SELECT count(*) n FROM member_mail_outbox').n,before);
});
test('Delivery failures retry five times, expose no PII, support recovery and erase accepted or expired payloads',async()=>{
 reset();const {id}=await enqueue();let at=now();for(let i=0;i<5;i++){assert(await drainContactMail({now:at,deliver:async()=>{throw Error('private provider body');}}));at=one('SELECT available_at FROM contact_mail_outbox WHERE id=?',id).available_at;}
 assert.equal(one('SELECT status FROM contact_mail_outbox').status,'failed');const status=JSON.stringify(contactQueueStatus());for(const secret of ['payload','token_hash',message.email,message.name,message.message,'private provider body'])assert(!status.includes(secret));assert(retryContactMail(id).saved);assert.equal(retryContactMail(id).status,409);
 let delivered;await drainContactMail({deliver:async(email,options)=>{delivered=email;assert(options.messageId.startsWith('<arena-contact-'));}});assert.equal(delivered.to,'arenaturka@gmail.com');assert.equal(one('SELECT payload FROM contact_mail_outbox').payload,'');assert.equal(one('SELECT status FROM contact_mail_outbox').status,'sent');assert.equal(retryContactMail(id).status,409);
 reset();await enqueue();await drainContactMail({now:now()+7*86400+1,deliver:async()=>assert.fail('expired message delivered')});assert.equal(one('SELECT status FROM contact_mail_outbox').status,'expired');assert.equal(one('SELECT payload FROM contact_mail_outbox').payload,'');
});
test('Owner leases protect concurrent consumers and killed deliveries resume after lease expiry',async()=>{
 reset();await enqueue();const child=spawn(process.execPath,['--input-type=module','-e',`const {drainContactMail}=await import('./src/lib/contact-mail.mjs');await drainContactMail({deliver:async()=>{console.log('claimed');await new Promise(()=>{});}});`],{env:{...process.env},stdio:['ignore','pipe','pipe']});let output='';await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('claim timeout')),10000);child.stdout.on('data',chunk=>{output+=chunk;if(output.includes('claimed')){clearTimeout(timer);resolve();}});child.on('error',reject);});assert.equal(await drainContactMail({deliver:async()=>assert.fail('double claim')}),false);child.kill('SIGKILL');await once(child,'exit');run('UPDATE contact_mail_outbox SET lease_until=0');let count=0;assert(await drainContactMail({deliver:async()=>{count++;}}));assert.equal(count,1);assert.equal(one('SELECT attempts FROM contact_mail_outbox').attempts,2);
});
test('Transport keeps the configured sender, fixed recipient and TLS; no files, HTML or arbitrary envelope are forwarded',async()=>{
 const nodemailer=(await import('nodemailer')).default,{sendSystemEmail}=await import('../src/lib/member-mail.mjs');const original=nodemailer.createTransport;let options,mail,closed=false;
 nodemailer.createTransport=value=>{options=value;return {sendMail:async value=>{mail=value;return {accepted:['arenaturka@gmail.com'],rejected:[]};},close:()=>closed=true};};
 try{await sendSystemEmail({...contactEmail(message,1),from:'attacker@example.test',cc:'victim@example.test',envelope:{to:'victim@example.test'},html:'<img src="file:///private">',attachments:[{path:'/private'}]});assert(options.requireTLS);assert(options.disableFileAccess);assert(options.disableUrlAccess);assert.equal(mail.from,'fixture@example.test');assert.equal(mail.to,'arenaturka@gmail.com');for(const key of ['cc','bcc','envelope','html','attachments'])assert(!Object.hasOwn(mail,key));assert(closed);}finally{nodemailer.createTransport=original;}
});
test('Aborted submissions do not write and stale delivery owners cannot erase a newer lease',async()=>{
 reset();const ctx=context();const controller=new AbortController();controller.abort();ctx.request=new Request(ctx.request,{signal:controller.signal});assert.equal((await submitContact(ctx)).status,503);assert.equal(one('SELECT count(*) n FROM contact_mail_outbox').n,0);
 await enqueue();await drainContactMail({deliver:async()=>{run("UPDATE contact_mail_outbox SET lease_owner='new-owner',lease_until=?",now()+90);}});assert.equal(one('SELECT status FROM contact_mail_outbox').status,'pending');assert(one('SELECT payload FROM contact_mail_outbox').payload);run('UPDATE contact_mail_outbox SET lease_until=0');await drainContactMail({deliver:async()=>{}});assert.equal(one('SELECT payload FROM contact_mail_outbox').payload,'');
});
test('Daily caps persist across hourly windows and expiry cleanup continues when SMTP is unconfigured',async()=>{
 reset();const at=now();for(let i=0;i<100;i++){const time=at+Math.floor(i/25)*3601;assert((await enqueue('day'+i,'day-ip'+i,{...message,email:`day${i}@example.test`},time)).accepted);await drainContactMail({now:time,deliver:async()=>{}});}assert.equal((await enqueue('day101','fresh-ip',{...message,email:'day101@example.test'},at+4*3601)).status,429);
 reset();await enqueue();const original=process.env.SMTP_FROM;delete process.env.SMTP_FROM;try{await drainContactMail({now:at+8*86400,deliver:async()=>assert.fail('unconfigured SMTP delivered')});assert.equal(one("SELECT count(*) n FROM contact_mail_outbox WHERE payload<>''").n,0);}finally{process.env.SMTP_FROM=original;}
});
