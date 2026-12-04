import {createHash,createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {isIP} from 'node:net';
import {one,all,run} from './db.mjs';
import {writeDatabase} from './db-write.mjs';
import {requestById,currentQuote,salesEnabled,partnershipReady,overlaps,event} from './partnerships.mjs';
import {SITE} from './core.mjs';
import {iyzicoConfig,iyzicoReady,iyzicoRequest,verifySignature,paymentPageURL,INITIALIZE,RETRIEVE} from './iyzico-client.mjs';
const now=()=>Math.floor(Date.now()/1000),hash=s=>createHash('sha256').update(s).digest('hex');
const fail=(error,status=409)=>({error,status});
export const paymentForQuote=id=>one('SELECT * FROM partnership_payments WHERE quote_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1',id);
function encrypt(value){const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',Buffer.from(process.env.MEMBER_MAIL_QUEUE_KEY,'hex'),iv);const data=Buffer.concat([c.update(JSON.stringify(value),'utf8'),c.final()]);return Buffer.concat([iv,c.getAuthTag(),data]).toString('base64');}
function decrypt(value){const b=Buffer.from(value,'base64'),c=createDecipheriv('aes-256-gcm',Buffer.from(process.env.MEMBER_MAIL_QUEUE_KEY,'hex'),b.subarray(0,12));c.setAuthTag(b.subarray(12,28));return JSON.parse(Buffer.concat([c.update(b.subarray(28)),c.final()]).toString('utf8'));}
export function resumePaymentURL(a){
 if(!a||a.state!=='ready'||a.expires_at<=now()||a.environment!==iyzicoConfig().environment)return '';
 try{return paymentPageURL(decrypt(a.encrypted_session).url,a.environment);}catch{return '';}
}
export function buyerFields(input){
 const fields={name:80,surname:80,identityNumber:11,gsmNumber:16,address:500,city:100,country:100},buyer={};
 for(const [key,max]of Object.entries(fields)){const v=String(input[key]||'').trim();if(!v||v.length>max||/[\x00-\x1f\x7f]/.test(v))return fail('Ödeme için gerekli alıcı bilgilerini kontrol edin.',422);buyer[key]=v;}
 if(!/^\d{11}$/.test(buyer.identityNumber)||!/^\+[1-9]\d{9,14}$/.test(buyer.gsmNumber))return fail('Kimlik numarası 11 hane, telefon ülke koduyla (+90...) olmalı.',422);
 return {buyer};
}
export async function startPayment(quoteId,input,ip,{call=iyzicoRequest,config=iyzicoConfig()}={}){
 if(!iyzicoReady()||!partnershipReady())return fail('Otomatik ödeme şu anda kullanılamıyor.',503);
 const checked=buyerFields(input);if(checked.error)return checked;
 if(!isIP(ip))return fail('İstek adresi doğrulanamadı.',422);
 const time=now(),id=randomBytes(16).toString('hex');
 const reserved=await writeDatabase(()=>{
  const q=one('SELECT * FROM partnership_quotes WHERE id=?',quoteId),r=q&&requestById(q.request_id);
  if(!q||!r||r.current_quote_id!==q.id||r.status!=='accepted'||!q.accepted_at||!salesEnabled()||q.expires_at<=time+60||r.payment_url)return fail('Geçerli ve kabul edilmiş bir teklif gereklidir.');
  const existing=paymentForQuote(q.id);
  if(existing&&existing.state!=='failed'){
   if(existing.state==='ready'&&existing.expires_at>time&&existing.environment===config.environment)return {url:paymentPageURL(decrypt(existing.encrypted_session).url,config.environment)};
   return fail('Önceki ödeme henüz sonuçlanmadı. Sonucu kontrol edin veya ekiple iletişime geçin.');
  }
  if(one('SELECT count(*) n FROM partnership_payments WHERE quote_id=?',q.id).n>=5)return fail('Ödeme deneme sınırına ulaşıldı. Ekiple iletişime geçin.',429);
  run('INSERT INTO partnership_payments(id,request_id,quote_id,amount,environment,created_at) VALUES(?,?,?,?,?,?)',id,r.id,q.id,q.total,config.environment,time);
  return {q,r};
 });
 if(reserved.error||reserved.url)return reserved;
 const {q,r}=reserved,b=checked.buyer,payload=JSON.parse(r.payload),price=(q.total/100).toFixed(2);
 const body={locale:'tr',conversationId:id,price,paidPrice:price,currency:'TRY',basketId:q.id,paymentGroup:'PRODUCT',enabledInstallments:[1],callbackUrl:SITE+'/is-birligi/odeme/sonuc',buyer:{id:String(r.id),name:b.name,surname:b.surname,identityNumber:b.identityNumber,gsmNumber:b.gsmNumber,email:payload.email,registrationAddress:b.address,city:b.city,country:b.country,ip},billingAddress:{address:b.address,contactName:b.name+' '+b.surname,city:b.city,country:b.country},basketItems:[{id:q.id,name:q.title,category1:'Sponsorlu içerik',itemType:'VIRTUAL',price}]};
 try{
  const result=await call(INITIALIZE,body,{config});
  if(result.status==='failure'){
   await writeDatabase(()=>run("UPDATE partnership_payments SET state='failed',error_code='initialize_rejected' WHERE id=?",id));
   return fail('iyzico ödemeyi başlatamadı. Bilgilerinizi kontrol ederek tekrar deneyin.',502);
  }
  const url=paymentPageURL(result.paymentPageUrl,config.environment);
  if(result.status!=='success'||result.conversationId!==id||!url||!/^[-a-zA-Z0-9]{16,200}$/.test(result.token||'')||!verifySignature(result,['conversationId','token'],config.secretKey))throw new Error('invalid');
  const ttl=Number(result.tokenExpireTime);if(!Number.isInteger(ttl)||ttl<1||ttl>86400)throw new Error('invalid');
  await writeDatabase(()=>run("UPDATE partnership_payments SET state='ready',token_hash=?,encrypted_session=?,expires_at=? WHERE id=?",hash(result.token),encrypt({token:result.token,url}),time+ttl,id));
  const current=requestById(r.id);
  if(current.status!=='accepted'||current.current_quote_id!==q.id||q.expires_at<=now())return fail('Teklif ödeme başlatılırken değişti. Ekiple iletişime geçin.');
  return {url};
 }catch{
  await writeDatabase(()=>run("UPDATE partnership_payments SET state='uncertain',error_code='initialize_uncertain' WHERE id=? AND state='initializing'",id));
  return fail('Ödeme başlangıcı doğrulanamadı. Çift ödeme oluşmaması için yeni deneme durduruldu; ekiple iletişime geçin.',503);
 }
}
export function applyPaymentResult(id,result,config=iyzicoConfig(),time=now()){
 const a=one('SELECT * FROM partnership_payments WHERE id=?',id);if(!a)return fail('Ödeme bulunamadı.',404);
 if(a.state==='paid')return {saved:true};
 const session=decrypt(a.encrypted_session);
 if(a.environment!==config.environment||result.status!=='success'||result.conversationId!==a.id||result.token!==session.token||!verifySignature(result,['paymentStatus','paymentId','currency','basketId','conversationId','paidPrice','price','token'],config.secretKey))return fail('Ödeme sonucu doğrulanamadı.',502);
 const cents=v=>/^\d+(?:\.\d{1,2})?$/.test(String(v))?Math.round(Number(v)*100):NaN;
 if(result.currency!=='TRY'||result.basketId!==a.quote_id||cents(result.price)!==a.amount||cents(result.paidPrice)!==a.amount)return fail('Ödeme tutarı veya teklif eşleşmiyor.',502);
 const q=one('SELECT * FROM partnership_quotes WHERE id=?',a.quote_id),r=requestById(a.request_id);
 if(result.paymentStatus!=='SUCCESS'){
  // Keep the session reserved: a failed card attempt can still be retried on the hosted page.
  run("UPDATE partnership_payments SET checked_at=?,error_code='payment_not_successful' WHERE id=?",time,id);return {pending:true};
 }
 const item=result.itemTransactions?.find(x=>x.itemId===a.quote_id);
 if(!/^\d{1,40}$/.test(String(result.paymentId))||!item||!/^\d{1,40}$/.test(String(item.paymentTransactionId))||cents(item.price)!==a.amount||result.itemTransactions.length!==1)return fail('Ödeme kalemi doğrulanamadı.',502);
 if(Number(result.fraudStatus)!==1||![1,2].includes(Number(item.transactionStatus))){run("UPDATE partnership_payments SET state='review',checked_at=?,error_code='fraud_review' WHERE id=?",time,id);return {pending:true};}
 if(r.current_quote_id!==a.quote_id||r.status!=='accepted'||r.paid_quote_id||q.expires_at<=time||overlaps(q.visible_from,q.visible_until,r.id,time)||one('SELECT 1 FROM partnership_requests WHERE payment_reference=?','iyzico:'+result.paymentId)){
  run("UPDATE partnership_payments SET state='review',payment_id=?,transaction_id=?,checked_at=?,error_code='manual_reconciliation' WHERE id=?",String(result.paymentId),String(item.paymentTransactionId),time,id);return {pending:true};
 }
 run("UPDATE partnership_payments SET state='paid',payment_id=?,transaction_id=?,checked_at=?,error_code='' WHERE id=?",String(result.paymentId),String(item.paymentTransactionId),time,id);
 run("UPDATE partnership_requests SET status='paid',paid_quote_id=?,payment_reference=?,version=version+1,updated_at=? WHERE id=?",q.id,'iyzico:'+result.paymentId,time,r.id);
 event(r.id,'iyzico','payment-verified',time);return {saved:true};
}
export async function reconcilePayment(id,{call=iyzicoRequest,config=iyzicoConfig()}={}){
 const time=now();
 const claimed=await writeDatabase(()=>{
  const a=one('SELECT * FROM partnership_payments WHERE id=?',id);
  if(!a||!a.encrypted_session||a.environment!==config.environment)return fail('Ödeme bulunamadı.',404);
  if(a.state==='paid')return {saved:true};
  if(a.lease_until>time||a.checked_at>time-10)return {pending:true};
  run('UPDATE partnership_payments SET lease_until=? WHERE id=?',time+30,id);return {a};
 });
 if(!claimed.a)return claimed;
 try{
  const a=claimed.a,session=decrypt(a.encrypted_session),result=await call(RETRIEVE,{locale:'tr',conversationId:a.id,token:session.token},{config});
  return await writeDatabase(()=>applyPaymentResult(id,result,config));
 }catch{return fail('iyzico sonucu şu anda sorgulanamıyor. Otomatik kontrol tekrar deneyecek.',503);}
 finally{await writeDatabase(()=>run('UPDATE partnership_payments SET lease_until=0,checked_at=? WHERE id=?',now(),id));}
}
export async function callbackPayment(token){
 if(!/^[-a-zA-Z0-9]{16,200}$/.test(token||''))return fail('Geçersiz bildirim.',400);
 const a=one('SELECT id FROM partnership_payments WHERE token_hash=?',hash(token));
 return a?reconcilePayment(a.id):fail('Ödeme bulunamadı.',404);
}
export const duePayments=()=>all("SELECT id FROM partnership_payments WHERE state IN ('ready','review') AND encrypted_session<>'' AND checked_at<? AND lease_until<? ORDER BY checked_at LIMIT 4",now()-60,now());
