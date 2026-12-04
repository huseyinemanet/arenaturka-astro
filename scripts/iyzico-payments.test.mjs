import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHmac} from 'node:crypto';
const dir=mkdtempSync(join(tmpdir(),'arena-iyzico-test-'));process.env.DATA_DIR=dir;delete process.env.ARENA_SCHEMA_PREPARED;
process.env.MEMBER_MAIL_QUEUE_KEY='a'.repeat(64);process.env.IYZICO_API_KEY='fixture-key';process.env.IYZICO_SECRET_KEY='fixture-secret';process.env.IYZICO_ENVIRONMENT='live';
const {db,run,one}=await import('../src/lib/db.mjs');const {writeDatabase}=await import('../src/lib/db-write.mjs');
const p=await import('../src/lib/partnerships.mjs'),pay=await import('../src/lib/iyzico-payments.mjs'),client=await import('../src/lib/iyzico-client.mjs');
const config=client.iyzicoConfig(),time=Math.floor(Date.now()/1000),local=t=>new Date(t*1000+10800000).toISOString().slice(0,16);
const buyer={name:'Fixture',surname:'Buyer',identityNumber:'11111111110',gsmNumber:'+905350000000',address:'Synthetic test address',city:'Istanbul',country:'Turkey'};
let counter=0;
async function fixture(){const n=++counter;const app={service:'article',brand:'Test',name:'Test Buyer',email:'test'+n+'@example.test',brief:'A synthetic sponsor request only.',flexible:'1'};
 const r=await writeDatabase(()=>p.receiveApplication(app,'token'+n,'ip'+n));run("INSERT INTO settings VALUES('partnership_sales_enabled','1') ON CONFLICT(key) DO UPDATE SET value='1'");
 await writeDatabase(()=>p.managePartnership(r.id,1,'quote',{title:'Test quote',scope:'Synthetic scope for automated testing.',material:'Synthetic original content for automated testing.',terms:p.standardTerms,net:'100',vat:'20',publish_at:local(time+7200),expires_at:local(time+3600)},'fixture'));
 const q=p.currentQuote(p.requestById(r.id));await writeDatabase(()=>p.acceptQuote(p.quoteToken(q.id),q.id));return q;}
const sign=(r,keys)=>({...r,signature:createHmac('sha256',config.secretKey).update(keys.map(k=>['price','paidPrice'].includes(k)?String(Number(r[k])):r[k]).join(':')).digest('hex')});
async function initialize(q){let captured;const call=async(path,body)=>{captured=body;return sign({status:'success',conversationId:body.conversationId,token:'fixture-token-'+body.conversationId,paymentPageUrl:'https://cpp.iyzipay.com/?token=fixture',tokenExpireTime:1800},['conversationId','token']);};
 const response=await pay.startPayment(q.id,buyer,'127.0.0.1',{call});assert(response.url);return {a:pay.paymentForQuote(q.id),body:captured};}
function result(a,changes={}){return sign({status:'success',paymentStatus:'SUCCESS',paymentId:String(10000+counter),currency:'TRY',basketId:a.quote_id,conversationId:a.id,price:'120.00',paidPrice:120,token:'fixture-token-'+a.id,fraudStatus:1,itemTransactions:[{itemId:a.quote_id,paymentTransactionId:String(20000+counter),price:120,transactionStatus:2}],...changes},['paymentStatus','paymentId','currency','basketId','conversationId','paidPrice','price','token']);}
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
test('Authorization signs exact path and serialized body; URL and signature fail closed',()=>{
 const body={locale:'tr'},nonce='fixed';const expected=createHmac('sha256',config.secretKey).update(nonce+client.INITIALIZE+JSON.stringify(body)).digest('hex');assert.equal(Buffer.from(client.authorization(client.INITIALIZE,body,config,nonce).split(' ')[1],'base64').toString(),`apiKey:fixture-key&randomKey:fixed&signature:${expected}`);
 for(const url of ['https://evil.test/','https://cpp.iyzipay.com.evil.test/','http://cpp.iyzipay.com/','https://user@cpp.iyzipay.com/'])assert.equal(client.paymentPageURL(url,'live'),'');assert.equal(client.verifySignature({signature:'a'},[],config.secretKey),false);
});
test('Concurrent initialization reserves one checkout and never stores buyer data or plaintext tokens',async()=>{
 const q=await fixture();let release,entered;const wait=new Promise(r=>release=r),started=new Promise(r=>entered=r);let calls=0;
 const first=pay.startPayment(q.id,buyer,'127.0.0.1',{call:async(path,b)=>{calls++;entered();await wait;return sign({status:'success',conversationId:b.conversationId,token:'fixture-token-'+b.conversationId,paymentPageUrl:'https://cpp.iyzipay.com/?token=fixture',tokenExpireTime:1800},['conversationId','token']);}});
 await started;assert.equal((await pay.startPayment(q.id,buyer,'127.0.0.1')).status,409);release();assert((await first).url);assert.equal(calls,1);
 const a=pay.paymentForQuote(q.id);assert(!JSON.stringify(a).includes(buyer.identityNumber));assert(!a.encrypted_session.includes('fixture-token'));assert(a.token_hash);
 assert.throws(()=>run("UPDATE partnership_requests SET payment_url='https://iyzi.link/test' WHERE id=?",q.request_id),/iyzico/);
 assert.throws(()=>run("UPDATE partnership_requests SET current_quote_id=NULL WHERE id=?",q.request_id),/iyzico/);
});
test('Verified result is atomic and duplicate callbacks cannot record payment twice',async()=>{
 const q=await fixture(),{a,body}=await initialize(q);assert.equal(body.price,'120.00');assert.deepEqual(body.enabledInstallments,[1]);assert.equal(body.basketItems[0].itemType,'VIRTUAL');assert.equal(body.shippingAddress,undefined);
 assert.equal((await writeDatabase(()=>pay.applyPaymentResult(a.id,result(a)))).saved,true);const version=p.requestById(q.request_id).version;
 assert.equal((await writeDatabase(()=>pay.applyPaymentResult(a.id,result(a)))).saved,true);assert.equal(p.requestById(q.request_id).version,version);assert.equal(p.requestById(q.request_id).status,'paid');assert.equal(one("SELECT count(*) n FROM partnership_events WHERE request_id=? AND action='payment-verified'",q.request_id).n,1);
});
test('Forged signatures, totals, currencies, tokens and order IDs cannot settle',async()=>{
 const q=await fixture(),{a}=await initialize(q);
 for(const response of [{...result(a),signature:'0'.repeat(64)},result(a,{price:119}),result(a,{paidPrice:119}),result(a,{currency:'USD'}),result(a,{basketId:'other'}),result(a,{token:'another-valid-token'}),result(a,{conversationId:'other'})])assert((await writeDatabase(()=>pay.applyPaymentResult(a.id,response))).error);
 assert.equal(p.requestById(q.request_id).status,'accepted');
});
test('Fraud review and late payment remain unfulfilled; failed card does not unlock a reusable session',async()=>{
 const q=await fixture(),{a}=await initialize(q);assert((await writeDatabase(()=>pay.applyPaymentResult(a.id,result(a,{fraudStatus:0})))).pending);assert.equal(p.requestById(q.request_id).status,'accepted');
 assert((await writeDatabase(()=>pay.applyPaymentResult(a.id,result(a),config,time+8000))).pending);assert.equal(pay.paymentForQuote(q.id).error_code,'manual_reconciliation');assert.equal(p.requestById(q.request_id).status,'accepted');
 const q2=await fixture(),{a:a2}=await initialize(q2);assert((await writeDatabase(()=>pay.applyPaymentResult(a2.id,result(a2,{paymentStatus:'FAILURE'})))).pending);assert.notEqual(pay.paymentForQuote(q2.id).state,'failed');
});
test('Timeout or malformed initialization blocks retries instead of creating duplicate charges',async()=>{
 const q=await fixture();assert.equal((await pay.startPayment(q.id,buyer,'127.0.0.1',{call:async()=>{throw Error('timeout');}})).status,503);assert.equal(pay.paymentForQuote(q.id).state,'uncertain');let calls=0;assert.equal((await pay.startPayment(q.id,buyer,'127.0.0.1',{call:async()=>{calls++;}})).status,409);assert.equal(calls,0);
});
test('Unknown callback token never contacts provider; retrieval rechecks persisted state',async()=>{
 assert.equal((await pay.callbackPayment('unknown-token-1234567')).status,404);
 const q=await fixture(),{a}=await initialize(q);let calls=0;const call=async(path,b)=>{calls++;assert.equal(path,client.RETRIEVE);assert.equal(b.token,'fixture-token-'+a.id);return result(a);};assert((await pay.reconcilePayment(a.id,{call})).saved);assert((await pay.reconcilePayment(a.id,{call})).saved);assert.equal(calls,1);
});
test('Malformed buyer data and disabled sales do not create sessions',async()=>{
 const q=await fixture();assert.equal((await pay.startPayment(q.id,{...buyer,identityNumber:'fake'},'127.0.0.1')).status,422);run("UPDATE settings SET value='0' WHERE key='partnership_sales_enabled'");assert.equal((await pay.startPayment(q.id,buyer,'127.0.0.1')).status,409);assert.equal(pay.paymentForQuote(q.id),undefined);
});
