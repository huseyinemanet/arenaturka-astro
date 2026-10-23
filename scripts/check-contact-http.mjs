// Runs only against a new local fixture database and the freshly built server.
// No production credentials, network SMTP or real recipients are used.
import assert from 'node:assert/strict';
import {request as httpRequest} from 'node:http';
function fetch(url,{method='GET',headers={},body}={}){return new Promise((resolve,reject)=>{const request=httpRequest(url,{method,headers},response=>{const chunks=[];response.on('data',chunk=>chunks.push(chunk));response.on('end',()=>{const h=new Headers();for(const [key,value]of Object.entries(response.headers))for(const item of Array.isArray(value)?value:[value])if(item!==undefined)h.append(key,item);resolve(new Response(Buffer.concat(chunks),{status:response.statusCode,headers:h}));});});request.on('error',reject);request.end(body?.toString());});}
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {spawn} from 'node:child_process';import {once} from 'node:events';import {createServer} from 'node:net';
import {setTimeout as pause} from 'node:timers/promises';
const dir=mkdtempSync(join(tmpdir(),'arena-contact-http-'));
process.env.DATA_DIR=dir;process.env.MEMBER_MAIL_QUEUE_KEY='d'.repeat(64);process.env.MEMBER_MAIL_AVAILABLE='1';delete process.env.ARENA_SCHEMA_PREPARED;
for(const key of Object.keys(process.env))if(key.startsWith('SMTP_'))delete process.env[key];
const {db,one,run}=await import('../src/lib/db.mjs');
run("INSERT INTO pages(title,slug,content,status,created_at,updated_at) VALUES('İletişim','iletisim','<p>İletişim</p><h2>Haber ihbarı</h2><p>Mevcut iletişim içeriği.</p>','published',1,1) ON CONFLICT(slug) DO UPDATE SET content=excluded.content,status=excluded.status");
const listener=createServer();listener.listen(0,'127.0.0.1');await once(listener,'listening');const port=listener.address().port;await new Promise(resolve=>listener.close(resolve));
const env=Object.fromEntries(['PATH','HOME','NODE_ENV'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
const server=spawn(process.execPath,['dist/server/entry.mjs'],{env:{...env,HOST:'127.0.0.1',PORT:String(port),DATA_DIR:dir,SITE_ENV:'production',PUBLIC_SITE_URL:'https://arenaturka.com',MEMBER_MAIL_QUEUE_KEY:process.env.MEMBER_MAIL_QUEUE_KEY,MEMBER_MAIL_AVAILABLE:'1',ARENA_SCHEMA_PREPARED:'1'},stdio:['ignore','pipe','pipe']});let logs='';server.stdout.on('data',d=>logs+=d);server.stderr.on('data',d=>logs+=d);
const base='http://127.0.0.1:'+port,headers={Host:'arenaturka.com','X-Forwarded-Proto':'https'};
const get=()=>fetch(base+'/iletisim',{headers,redirect:'manual'});
try{
 let response;for(let i=0;i<100;i++){try{response=await get();if(response.status===200)break;}catch{}await pause(100);}assert.equal(response?.status,200,logs);
 const html=await response.text();assert.match(response.headers.get('cache-control'),/private.*no-store/);assert(html.includes('Bize mesaj gönderin'));assert(html.includes('placeholder="Adınız ve soyadınız"'));assert(html.includes('placeholder="ornek@eposta.com"'));assert.match(html,/<output[^>]+id="contact-message-count"[^>]*>0 \/ 5\.000<\/output>/);assert(html.includes('Mevcut iletişim içeriği.'));assert(!html.includes('googletagmanager.com/gtag'));
 const setCookie=response.headers.getSetCookie().find(c=>c.startsWith('arena_contact='));assert(setCookie);for(const option of ['HttpOnly','Secure','SameSite=Lax'])assert(setCookie.toLowerCase().includes(option.toLowerCase()));const cookie=setCookie.split(';')[0],csrf=html.match(/name="csrf" value="([^"]+)"/)[1];
 const fields={topic:'correction',name:'HTTP Fixture',email:'http-fixture@example.test',message:'Synthetic contact journey, never sent through SMTP.',company_website:'',csrf};
 const post=(values=fields,extra={})=>fetch(base+'/iletisim',{method:'POST',headers:{...headers,Origin:'https://arenaturka.com','Content-Type':'application/x-www-form-urlencoded',Cookie:cookie,...extra},body:new URLSearchParams(values),redirect:'manual'});
 assert.equal((await post(fields,{Origin:'https://evil.example'})).status,403);assert.equal((await post({...fields,csrf:'wrong'})).status,403);
 await pause(3100);const spam=await post({...fields,company_website:'spam'});assert.equal(spam.status,422,(await spam.text()).slice(0,3000));assert.equal((await post({...fields,email:'bad-address'})).status,422);
 const bad=await post({...fields,message:'short'});assert.equal(bad.status,422);const invalidHtml=await bad.text();assert(invalidHtml.includes('HTTP Fixture'));assert.match(invalidHtml,/<output[^>]+id="contact-message-count"[^>]*>5 \/ 5\.000<\/output>/);assert.equal(one('SELECT count(*) n FROM contact_mail_outbox').n,0);
 const accepted=await post();assert.equal(accepted.status,303);assert.equal(accepted.headers.get('location'),'/iletisim#iletisim-formu');assert.equal(one('SELECT count(*) n FROM contact_mail_outbox').n,1);assert.equal((await post()).status,303);assert.equal(one('SELECT count(*) n FROM contact_mail_outbox').n,1);
 const notice=accepted.headers.getSetCookie().find(c=>c.startsWith('arena_contact_notice=')).split(';')[0];const success=await fetch(base+'/iletisim',{headers:{...headers,Cookie:cookie+'; '+notice}});assert((await success.text()).includes('Mesajınız alındı.'));
 const {drainContactMail}=await import('../src/lib/contact-mail.mjs');let delivered;await drainContactMail({deliver:async value=>{delivered=value;}});assert.equal(delivered.to,'arenaturka@gmail.com');assert.equal(delivered.replyTo.address,fields.email);assert.equal(one('SELECT payload FROM contact_mail_outbox').payload,'');assert.equal(one('SELECT status FROM contact_mail_outbox').status,'sent');
 console.log('PASS actual HTTP contact form, CSRF/Origin, spam rejection, retained input, encrypted queue, redirect/notice, worker delivery and payload erasure');
}finally{server.kill('SIGTERM');await once(server,'exit');db.close();rmSync(dir,{recursive:true,force:true});}
