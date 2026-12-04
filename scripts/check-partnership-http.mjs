// Fresh fixture data and a real production build; never production data, SMTP or payments.
import assert from 'node:assert/strict';import {request as httpRequest} from 'node:http';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {spawn} from 'node:child_process';import {once} from 'node:events';import {createServer} from 'node:net';import {setTimeout as pause} from 'node:timers/promises';
const dir=mkdtempSync(join(tmpdir(),'arena-partnership-http-'));process.env.DATA_DIR=dir;process.env.MEMBER_MAIL_QUEUE_KEY='e'.repeat(64);delete process.env.ARENA_SCHEMA_PREPARED;
for(const key of Object.keys(process.env))if(key.startsWith('SMTP_'))delete process.env[key];
const {db,one,run}=await import('../src/lib/db.mjs');const {digest}=await import('../src/lib/core.mjs');const p=await import('../src/lib/partnerships.mjs');const f=await import('../src/lib/partnership-form.mjs');const {writeDatabase}=await import('../src/lib/db-write.mjs');
const now=Math.floor(Date.now()/1000),adminToken='fixture-admin-token',csrf='fixture-admin-csrf';const aid=Number(run("INSERT INTO admins(username,password_hash) VALUES('partnership-fixture','disabled')").lastInsertRowid);run('INSERT INTO sessions VALUES(?,?,?,?)',digest(adminToken),aid,csrf,now+600);
const category=Number(run("INSERT INTO categories(name,slug) VALUES('Fixture','fixture-partnership')").lastInsertRowid),author=Number(run("INSERT INTO members(login,display_name,registered_at) VALUES('fixture-partnership','Fixture',1)").lastInsertRowid);
const listener=createServer();listener.listen(0,'127.0.0.1');await once(listener,'listening');const port=listener.address().port;await new Promise(resolve=>listener.close(resolve));
const env=Object.fromEntries(['PATH','HOME','NODE_ENV'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
// A child-only preload simulates the external provider. It is created in the
// disposable fixture directory, never imported by the deployed application.
const providerMock=join(dir,'provider-fixture.mjs');
writeFileSync(providerMock,`import {createHmac} from 'node:crypto';
const original=globalThis.fetch,sessions=new Map();
const sign=(r,keys)=>({...r,signature:createHmac('sha256','fixture-secret').update(keys.map(k=>['price','paidPrice'].includes(k)?String(Number(r[k])):String(r[k])).join(':')).digest('hex')});
globalThis.fetch=async(url,options)=>{
 if(!String(url).startsWith('https://api.iyzipay.com/'))return original(url,options);
 const b=JSON.parse(options.body);
 if(String(url).endsWith('/initialize/auth/ecom')){const token='http-fixture-'+b.conversationId;sessions.set(token,b);return Response.json(sign({status:'success',conversationId:b.conversationId,token,paymentPageUrl:'https://cpp.iyzipay.com/?token='+token,tokenExpireTime:1800},['conversationId','token']));}
 const old=sessions.get(b.token);if(!old)return Response.json({status:'failure'});
 return Response.json(sign({status:'success',paymentStatus:'SUCCESS',conversationId:b.conversationId,token:b.token,paymentId:'99990001',basketId:old.basketId,currency:'TRY',price:old.price,paidPrice:old.paidPrice,fraudStatus:1,itemTransactions:[{itemId:old.basketId,paymentTransactionId:'99990002',price:old.price,transactionStatus:2}]},['paymentStatus','paymentId','currency','basketId','conversationId','paidPrice','price','token']));
};`);
const server=spawn(process.execPath,['dist/server/entry.mjs'],{env:{...env,NODE_OPTIONS:'--import='+providerMock,IYZICO_API_KEY:'fixture-key',IYZICO_SECRET_KEY:'fixture-secret',IYZICO_ENVIRONMENT:'live',HOST:'127.0.0.1',PORT:String(port),DATA_DIR:dir,SITE_ENV:'production',PUBLIC_SITE_URL:'https://arenaturka.com',MEMBER_MAIL_QUEUE_KEY:process.env.MEMBER_MAIL_QUEUE_KEY,ARENA_SCHEMA_PREPARED:'1'},stdio:['ignore','pipe','pipe']});let logs='';server.stdout.on('data',d=>logs+=d);server.stderr.on('data',d=>logs+=d);
const base='http://127.0.0.1:'+port,headers={'X-Real-IP':'192.0.2.3',Host:'arenaturka.com','X-Forwarded-Proto':'https'};
function fetch(path,{method='GET',cookie='',fields,extra={}}={}){return new Promise((resolve,reject)=>{const req=httpRequest(base+path,{method,headers:{...headers,...(method==='POST'?{Origin:'https://arenaturka.com','Content-Type':'application/x-www-form-urlencoded'}:{}),...(cookie?{Cookie:cookie}:{}),...extra}},res=>{const chunks=[];res.on('data',d=>chunks.push(d));res.on('end',()=>{const h=new Headers();for(const [k,v]of Object.entries(res.headers))for(const item of Array.isArray(v)?v:[v])if(item!==undefined)h.append(k,item);resolve(new Response(Buffer.concat(chunks),{status:res.statusCode,headers:h}));});});req.on('error',reject);req.end(fields?new URLSearchParams(fields).toString():undefined);});}
const adminCookie='arena_admin='+adminToken,local=n=>new Date(n*1000+10800000).toISOString().slice(0,16);
const app={service:'article',brand:'Fixture Game',website:'https://example.test/',flexible:'1',brief:'A useful original game announcement for readers.',name:'Synthetic Contact',email:'contact@example.test',material_url:'',budget:'10.000,50',company_website:''};
const manage=(id,operation,fields={})=>fetch('/admin/is-birlikleri/'+id,{method:'POST',cookie:adminCookie,fields:{csrf,version:String(p.requestById(id).version),operation,...fields}});
async function status(response,expected){assert.equal(response.status,expected,(await response.clone().text()).slice(0,800));return response;}
try{
 let response;for(let i=0;i<100;i++){try{response=await fetch('/is-birligi');if(response.status===200)break;}catch{}await pause(100);}await status(response,200);
 const html=await response.text();assert(html.includes('Birlikte ne yapalım?'));assert(html.includes('data-step="2"'));assert(!html.includes('googletagmanager.com/gtag'));assert.match(response.headers.get('cache-control'),/no-store/);assert.match(response.headers.get('x-robots-tag'),/noindex/);assert.equal(response.headers.get('referrer-policy'),'same-origin');
 const cookie=response.headers.getSetCookie().find(c=>c.startsWith('arena_partnership=')).split(';')[0],browser=cookie.split('=')[1],token=f.partnershipToken(browser,'application',now-4);
 const fields={...app,csrf:token};const apply=(changes={},extra={})=>fetch('/is-birligi',{method:'POST',cookie,fields:{...fields,...changes},extra});
 await status(await apply({}, {Origin:'https://evil.example'}),403);await status(await apply({csrf:'invalid'}),403);await status(await apply({company_website:'spam'}),422);const invalid=await status(await apply({email:'bad-email'}),422);assert((await invalid.text()).includes('partner-email-error'));
 const invalidBudget=await status(await apply({budget:'on bin'}),422);assert((await invalidBudget.text()).includes('partner-budget-error'));
 const invalidURL=await status(await apply({website:'javascript:alert(1)'}),422);assert((await invalidURL.text()).includes('partner-website-error'));
 const acceptedApplication=await status(await apply(),303);const notice=acceptedApplication.headers.getSetCookie().find(c=>c.startsWith('arena_partnership_notice=')).split(';')[0];const receivedPage=await fetch('/is-birligi',{cookie:cookie+'; '+notice});const receivedHtml=await receivedPage.text();assert(receivedHtml.includes('Başvurunuz alındı.'));assert(!receivedHtml.includes('href="/is-birligi?yeni=1#basvuru"'));await status(await apply(),303);assert.equal(one('SELECT count(*) n FROM partnership_requests').n,1);let r=one('SELECT * FROM partnership_requests');assert.equal(JSON.parse(r.payload).budget,'10.000,50');
 await status(await fetch('/admin/is-birlikleri'),303);await status(await fetch('/admin/is-birlikleri/'+r.id),303);await status(await fetch('/admin/is-birlikleri/'+r.id,{method:'POST',cookie:adminCookie,fields:{csrf:'wrong'}}),403);
 const quote={title:'Fixture approved game announcement',scope:'One sponsored article. At least 12 months of availability.',material:'Original approved article text with licensed illustration supplied by the brand.',terms:p.standardTerms,net:'1000',vat:'200',publish_at:local(now+7200),expires_at:local(now+3600)};
 await status(await manage(r.id,'quote',quote),409);
 await status(await fetch('/admin/is-birlikleri',{method:'POST',cookie:adminCookie,fields:{csrf,previous:'0',enabled:'1'}}),422);
 await status(await fetch('/admin/is-birlikleri',{method:'POST',cookie:adminCookie,fields:{csrf,previous:'0',enabled:'1',account:'1',service:'1',billing:'1'}}),303);
 await status(await manage(r.id,'quote',quote),303);const adminQuote=await status(await fetch('/admin/is-birlikleri/'+r.id,{cookie:adminCookie}),200);const adminQuoteHtml=await adminQuote.text();assert(adminQuoteHtml.includes('Başvurulara dön'));assert(adminQuoteHtml.includes('Güncel teklif'));assert(adminQuoteHtml.includes('data-slot="accordion"'));let q=p.currentQuote(p.requestById(r.id));const oldToken=p.quoteToken(q.id),oldPath='/is-birligi/teklif/'+oldToken;
 await status(await fetch('/is-birligi/teklif/'+'0'.repeat(64)),404);const offerPage=await status(await fetch(oldPath,{cookie}),200);assert.equal(offerPage.headers.get('referrer-policy'),'same-origin');const offerHtml=await offerPage.text();assert(!offerHtml.includes('googletagmanager.com/gtag'));assert(offerHtml.includes('1.200'));
 const accept=(path,id)=>fetch(path,{method:'POST',cookie,fields:{csrf:f.partnershipToken(browser,'quote:'+id,now-4),quote_id:id,accept:'1'}});
 await status(await accept(oldPath,q.id),303);assert.equal(p.requestById(r.id).status,'accepted');const captured=String(p.requestById(r.id).version);
 await status(await manage(r.id,'quote',{...quote,title:'Revised fixture announcement'}),303);assert.equal(p.requestById(r.id).status,'offered');await status(await fetch(oldPath),404);await status(await accept(oldPath,q.id),404);
 await status(await fetch('/admin/is-birlikleri/'+r.id,{method:'POST',cookie:adminCookie,fields:{csrf,version:captured,operation:'note',note:'Stale note must not overwrite'}}),409);assert.equal(p.requestById(r.id).note,'');
 q=p.currentQuote(p.requestById(r.id));const path='/is-birligi/teklif/'+p.quoteToken(q.id);await status(await accept(path,q.id),303);
 await status(await manage(r.id,'payment-link',{payment_url:'https://evil.example/pay'}),422);await status(await manage(r.id,'payment-link',{payment_url:'https://iyzi.link/fixture'}),303);
 await status(await manage(r.id,'paid',{reference:'fixture-payment-1'}),422);await status(await manage(r.id,'paid',{reference:'fixture-payment-1',verified:'1'}),303);
 await status(await manage(r.id,'draft',{category_id:String(category),author_id:String(author)}),303);let pub=one('SELECT * FROM partnership_publications WHERE request_id=?',r.id);
 const publish=(id)=>fetch('/api/manage',{method:'POST',cookie:adminCookie,fields:{csrf,action:'publish-post',id:String(id),version:String(one("SELECT version FROM content_versions WHERE kind='post' AND entity_id=?",id).version)}});
 await status(await publish(pub.post_id),409);
 // A second synthetic contract models time having passed without modifying an immutable quote.
 const past=now-86400;const older=await writeDatabase(()=>p.receiveApplication({...app,email:'older@example.test'},'older-fixture','192.0.2.2',past));const oldId=older.id;
 const prior={...quote,publish_at:local(past+7200),expires_at:local(past+3600),visible_from:local(past+7200),visible_until:local(now+7200)};
 assert((await writeDatabase(()=>p.managePartnership(oldId,p.requestById(oldId).version,'quote',prior,'fixture',past))).saved);const oldQ=p.currentQuote(p.requestById(oldId));await writeDatabase(()=>p.acceptQuote(p.quoteToken(oldQ.id),oldQ.id,past));await writeDatabase(()=>p.managePartnership(oldId,p.requestById(oldId).version,'payment-link',{payment_url:'https://iyzi.link/older-fixture'},'fixture',past));await writeDatabase(()=>p.managePartnership(oldId,p.requestById(oldId).version,'paid',{reference:'fixture-older-payment',verified:'1'},'fixture',past));
 await status(await manage(oldId,'draft',{category_id:String(category),author_id:String(author)}),303);pub=one('SELECT * FROM partnership_publications WHERE request_id=?',oldId);await status(await publish(pub.post_id),303);
 const post=one('SELECT * FROM posts WHERE id=?',pub.post_id);run('UPDATE posts SET content=content||? WHERE id=?','<p><a href="https://brand.example/">Brand link</a></p>',post.id);
 const article=await status(await fetch('/'+post.slug),200),articleHtml=await article.text();assert(articleHtml.includes('Sponsorlu içerik'));assert(articleHtml.includes('Fixture Game'));assert.match(articleHtml,/rel="[^"]*sponsored/);
 const home=await status(await fetch('/'),200);assert((await home.text()).includes('<aside class="partnership-sponsor-card"'));
 await status(await manage(oldId,'invoice',{reference:'fixture-invoice'}),303);await status(await manage(oldId,'complete'),409);await status(await manage(oldId,'refund_pending',{note:'Delivery outage; manual provider refund requested.'}),303);await status(await manage(oldId,'refunded',{note:'Provider confirmed refund.',reference:'fixture-refund',verified:'1'}),303);assert.equal(p.requestById(oldId).status,'refunded');const refundDetail=await status(await fetch('/admin/is-birlikleri/'+oldId,{cookie:adminCookie}),200);assert((await refundDetail.text()).includes('Fatura ve teslim'));assert(!(await (await fetch('/')).text()).includes('<aside class="partnership-sponsor-card"'));

 const auto=await writeDatabase(()=>p.receiveApplication({...app,email:'api-fixture@example.test'},'api-fixture','192.0.2.3',now));
 await status(await manage(auto.id,'quote',quote),303);const aq=p.currentQuote(p.requestById(auto.id));await status(await accept('/is-birligi/teklif/'+p.quoteToken(aq.id),aq.id),303);
 const paymentPath='/is-birligi/odeme/'+p.quoteToken(aq.id),paymentCSRF=f.partnershipToken(browser,'payment:'+aq.id,now-4);
 const paymentPage=await status(await fetch(paymentPath,{cookie}),200);assert.equal(paymentPage.headers.get('referrer-policy'),'same-origin');assert(!(await paymentPage.text()).includes('googletagmanager.com/gtag'));
 const buyer={csrf:paymentCSRF,operation:'start',name:'Fixture',surname:'Buyer',identityNumber:'11111111110',gsmNumber:'+905350000000',address:'Synthetic address only',city:'Istanbul',country:'Turkey',consent:'1'};
 await status(await fetch(paymentPath,{method:'POST',cookie,fields:buyer,extra:{Origin:'https://evil.example'}}),403);
 await status(await fetch(paymentPath,{method:'POST',cookie,fields:{...buyer,csrf:'wrong'}}),403);
 const landing=await status(await fetch(paymentPath,{method:'POST',cookie,fields:buyer}),200);assert((await landing.text()).includes('https://cpp.iyzipay.com/'));
 const attempt=one('SELECT * FROM partnership_payments WHERE quote_id=?',aq.id);assert.equal(attempt.state,'ready');assert(!JSON.stringify(attempt).includes(buyer.identityNumber));
 // The exact Nginx callback location normalizes Origin/Sec-Fetch-Site.
 // Direct cross-origin requests still fail Astro's unchanged global gate.
 await status(await fetch('/is-birligi/odeme/sonuc',{method:'POST',fields:{token:'unknown-fixture-123456'},extra:{Origin:'https://cpp.iyzipay.com'}}),403);
 await status(await fetch('/is-birligi/odeme/sonuc',{method:'POST',fields:{token:'unknown-fixture-123456'},extra:{Origin:'https://arenaturka.com','Sec-Fetch-Site':'same-origin'}}),404);
 const callback=()=>fetch('/is-birligi/odeme/sonuc',{method:'POST',fields:{token:'http-fixture-'+attempt.id},extra:{Origin:'https://arenaturka.com','Sec-Fetch-Site':'same-origin'}});
 await status(await callback(),200);assert.equal(p.requestById(auto.id).status,'paid');const settledVersion=p.requestById(auto.id).version;await status(await callback(),200);assert.equal(p.requestById(auto.id).version,settledVersion);
 assert.equal(one('SELECT transaction_id FROM partnership_payments WHERE id=?',attempt.id).transaction_id,'99990002');
 console.log('PASS iyzico actual HTTP private checkout, Origin/CSRF rejection, hosted redirect, cross-origin callback, signed retrieval and idempotent settlement (synthetic provider)');
 console.log('PASS partnership actual HTTP application/CSRF/idempotency/private routes/admin gate/immutable revised acceptance/payment/provider verification/premature publication/sponsored article and homepage/refund journey');
}finally{if(server.exitCode===null&&server.signalCode===null){const exited=once(server,'exit');server.kill('SIGTERM');await exited;}db.close();rmSync(dir,{recursive:true,force:true});}
