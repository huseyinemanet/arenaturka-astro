import {createCipheriv,createDecipheriv,createHmac,randomBytes,randomUUID} from 'node:crypto';
import {db,one,all,run} from './db.mjs';
import {memberMailConfigured,sendSystemEmail} from './member-mail.mjs';

export const CONTACT_RECIPIENT='arenaturka@gmail.com';
export const contactTopics={news:'Haber ihbarı ve basın duyurusu',partnership:'İş birliği ve reklam',correction:'Düzeltme talebi',technical:'Teknik sorun',other:'Diğer'};
export const contactKeyReady=()=>/^[a-f0-9]{64}$/.test(process.env.MEMBER_MAIL_QUEUE_KEY||'');
const key=()=>Buffer.from(process.env.MEMBER_MAIL_QUEUE_KEY,'hex');
export const contactDigest=value=>createHmac('sha256',key()).update('contact:'+value).digest('hex');
const aad=Buffer.from('arenaturka-contact-v1');
function seal(message){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),iv);cipher.setAAD(aad);const data=Buffer.concat([cipher.update(JSON.stringify(message),'utf8'),cipher.final()]);return JSON.stringify({iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:data.toString('base64')});}
function open(payload){const value=JSON.parse(payload),cipher=createDecipheriv('aes-256-gcm',key(),Buffer.from(value.iv,'base64'));cipher.setAAD(aad);cipher.setAuthTag(Buffer.from(value.tag,'base64'));return JSON.parse(Buffer.concat([cipher.update(Buffer.from(value.data,'base64')),cipher.final()]).toString('utf8'));}
const transaction=fn=>{db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec(result?.error?'ROLLBACK':'COMMIT');return result;}catch(error){db.exec('ROLLBACK');throw error;}};
export function validateContact(input){
 const values={topic:String(input.topic||''),name:String(input.name||'').trim(),email:String(input.email||'').trim().toLowerCase(),message:String(input.message||'').replace(/\r\n/g,'\n').trim()};
 const errors={};
 if(!Object.hasOwn(contactTopics,values.topic))errors.topic='Lütfen bir konu seçin.';
 if(values.name.length<2||values.name.length>80||/[\u0000-\u001f\u007f]/.test(values.name))errors.name='Adınızı 2 ile 80 karakter arasında yazın.';
 if(values.email.length>254||! /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(values.email))errors.email='Geçerli bir e-posta adresi yazın.';
 if(values.message.length<20||values.message.length>5000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(values.message))errors.message='Mesajınızı 20 ile 5.000 karakter arasında yazın.';
 return {values,errors};
}
// Caller owns the atomic write. Only bounded, validated messages can enter this
// separate queue; public traffic can never consume the membership mail capacity.
export function enqueueContact(message,token,ip,now=Math.floor(Date.now()/1000)){
 if(!memberMailConfigured())return {error:'Gönderim şu anda kullanılamıyor. E-posta adresimizden bize ulaşabilirsiniz.',status:503};
 const checked=validateContact(message);if(Object.keys(checked.errors).length)return {error:'Form bilgilerini kontrol edin.',status:422};
 const tokenHash=contactDigest('token:'+token),messageHash=contactDigest('message:'+JSON.stringify(checked.values));
 const prior=one('SELECT id,message_hash FROM contact_mail_outbox WHERE token_hash=?',tokenHash);
 if(prior)return prior.message_hash===messageHash?{accepted:true,id:prior.id}:{error:'Bu form daha önce gönderildi. Yeni bir mesaj için sayfayı yenileyin.',status:409};
 const rules=[['ip:'+ip,3600,5],['email:'+checked.values.email,3600,3],['global-hour',3600,30],['global-day',86400,100]];
 for(const [source,window,limit]of rules){const row=one('SELECT * FROM contact_form_limits WHERE key=?',contactDigest(source));if(row&&row.window_start>now-window&&row.count>=limit)return {error:'Kısa sürede çok fazla mesaj gönderildi. Lütfen daha sonra yeniden deneyin.',status:429};}
 if(one("SELECT COUNT(*) n FROM contact_mail_outbox WHERE status IN ('pending','failed') AND expires_at>?",now).n>=50)return {error:'Gönderim şu anda yoğun. Lütfen daha sonra yeniden deneyin veya e-posta kullanın.',status:503};
 run('DELETE FROM contact_form_limits WHERE key IN (SELECT key FROM contact_form_limits WHERE window_start<? LIMIT 100)',now-86400);
 for(const [source,window]of rules)run('INSERT INTO contact_form_limits VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN window_start<=? THEN 1 ELSE count+1 END,window_start=CASE WHEN window_start<=? THEN ? ELSE window_start END',contactDigest(source),now,now-window,now-window,now);
 const id=Number(run('INSERT INTO contact_mail_outbox(token_hash,message_hash,payload,created_at,updated_at,expires_at,available_at) VALUES(?,?,?,?,?,?,?)',tokenHash,messageHash,seal(checked.values),now,now,now+7*86400,now).lastInsertRowid);
 return {accepted:true,id};
}
export function contactEmail(message,id){
 const checked=validateContact(message);if(Object.keys(checked.errors).length)throw new Error('Invalid contact payload');
 const {topic,name,email,message:text}=checked.values;
 return {to:CONTACT_RECIPIENT,replyTo:{name,address:email},subject:'ArenaTurka İletişim: '+contactTopics[topic],text:`İletişim formu #${id}\nKonu: ${contactTopics[topic]}\nAd: ${name}\nE-posta: ${email}\n\nGönderen adresi ziyaretçi beyanıdır; adresin sahipliği doğrulanmamıştır.\n\n${text}`};
}
let sending=false;
export async function drainContactMail({deliver=sendSystemEmail,now=Math.floor(Date.now()/1000),signal}={}){
 if(sending||signal?.aborted)return false;
 sending=true;let job,renew;
 try{
  job=transaction(()=>{
   run("UPDATE contact_mail_outbox SET status='expired',payload='',lease_owner='',lease_until=0,error_code='expired',updated_at=? WHERE id IN (SELECT id FROM contact_mail_outbox WHERE status IN ('pending','failed') AND expires_at<=? LIMIT 100)",now,now);
   run("DELETE FROM contact_mail_outbox WHERE id IN (SELECT id FROM contact_mail_outbox WHERE status IN ('sent','expired') AND (updated_at<? OR id NOT IN (SELECT id FROM contact_mail_outbox WHERE status IN ('sent','expired') ORDER BY id DESC LIMIT 500)) LIMIT 100)",now-30*86400);
   if(!memberMailConfigured())return null;
   const candidate=one("SELECT * FROM contact_mail_outbox WHERE status='pending' AND expires_at>? AND available_at<=? AND lease_until<=? ORDER BY id LIMIT 1",now,now,now);
   if(!candidate)return null;
   if(candidate.attempts>=5){run("UPDATE contact_mail_outbox SET status='failed',error_code='worker-interrupted',lease_owner='',lease_until=0,updated_at=? WHERE id=?",now,candidate.id);return null;}
   const owner=randomUUID();run('UPDATE contact_mail_outbox SET lease_owner=?,lease_until=?,attempts=attempts+1,updated_at=? WHERE id=?',owner,now+90,now,candidate.id);
   return {...candidate,lease_owner:owner,attempts:candidate.attempts+1};
  });
  if(!job)return false;
  renew=setInterval(()=>{try{run("UPDATE contact_mail_outbox SET lease_until=? WHERE id=? AND lease_owner=? AND status='pending'",Math.floor(Date.now()/1000)+90,job.id,job.lease_owner);}catch{}},15000);renew.unref();
  try{
   const email=contactEmail(open(job.payload),job.id);
   await deliver(email,{signal,expiresAt:job.expires_at,messageId:`<arena-contact-${job.id}-${job.token_hash.slice(0,16)}@arenaturka.com>`});
   run("UPDATE contact_mail_outbox SET status='sent',payload='',lease_owner='',lease_until=0,error_code='',updated_at=? WHERE id=? AND lease_owner=? AND status='pending'",now,job.id,job.lease_owner);
  }catch{
   run("UPDATE contact_mail_outbox SET status=?,available_at=?,lease_owner='',lease_until=0,error_code='delivery-failed',updated_at=? WHERE id=? AND lease_owner=? AND status='pending'",job.attempts>=5?'failed':'pending',Math.min(job.expires_at-1,now+Math.min(900,30*2**job.attempts)),now,job.id,job.lease_owner);
   console.error('İletişim e-postası gönderilemedi; yeniden deneme kaydedildi.');
  }
  return true;
 }finally{clearInterval(renew);sending=false;}
}
export function contactQueueStatus(now=Math.floor(Date.now()/1000)){
 const counts=Object.fromEntries(['pending','failed','sent','expired'].map(status=>[status,Number(one('SELECT COUNT(*) n FROM contact_mail_outbox WHERE status=?',status).n)]));
 counts.retrying=Number(one("SELECT COUNT(*) n FROM contact_mail_outbox WHERE status='pending' AND error_code<>''").n);
 const rows=/** @type {Array<{id:number,status:string,attempts:number,error_code:string,created_at:number,updated_at:number,expires_at:number}>} */(all('SELECT id,status,attempts,error_code,created_at,updated_at,expires_at FROM contact_mail_outbox ORDER BY id DESC LIMIT 20')).map(row=>({...row,retryable:row.status==='failed'&&row.expires_at>now}));
 return {counts,rows};
}
export function retryContactMail(id,now=Math.floor(Date.now()/1000)){
 if(!Number.isSafeInteger(Number(id))||Number(id)<1)return {error:'Geçersiz gönderim.',status:400};
 return transaction(()=>{
  const row=one('SELECT * FROM contact_mail_outbox WHERE id=?',id);
  if(!row||row.status!=='failed'||row.expires_at<=now)return {error:'Bu gönderim yeniden denenemez.',status:409};
  if(!memberMailConfigured())return {error:'E-posta gönderimi yapılandırılmamış.',status:503};
  try{contactEmail(open(row.payload),row.id);}catch{return {error:'Gönderim kaydı doğrulanamadı.',status:409};}
  run("UPDATE contact_mail_outbox SET status='pending',attempts=0,available_at=?,lease_owner='',lease_until=0,error_code='',updated_at=? WHERE id=?",now,now,id);return {saved:true};
 });
}
