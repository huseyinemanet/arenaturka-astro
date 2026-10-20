import {createCipheriv,createDecipheriv,randomBytes,randomUUID} from 'node:crypto';
import {db,one,all,run} from './db.mjs';
import {digest} from './core.mjs';
import {memberMailConfigured,sendMemberEmail} from './member-mail.mjs';
const key=()=>Buffer.from(process.env.MEMBER_MAIL_QUEUE_KEY,'hex');
let sending=false;
const transaction=fn=>{db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result;}catch(error){db.exec('ROLLBACK');throw error;}};
function encrypt(message){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),iv);const data=Buffer.concat([cipher.update(JSON.stringify(message),'utf8'),cipher.final()]);return JSON.stringify({iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:data.toString('base64')});}
function decrypt(payload){const value=JSON.parse(payload),cipher=createDecipheriv('aes-256-gcm',key(),Buffer.from(value.iv,'base64'));cipher.setAuthTag(Buffer.from(value.tag,'base64'));return JSON.parse(Buffer.concat([cipher.update(Buffer.from(value.data,'base64')),cipher.final()]).toString());}
function event(id,type,code='',now=Math.floor(Date.now()/1000)){run('INSERT INTO member_mail_events(job_id,event,code,created_at) VALUES(?,?,?,?)',id,type,code,now);run('DELETE FROM member_mail_events WHERE job_id=? AND id NOT IN (SELECT id FROM member_mail_events WHERE job_id=? ORDER BY id DESC LIMIT 20)',id,id);}
function valid(message,now){
 return message.purpose.startsWith('account-')?one(`SELECT a.token_hash FROM member_account_actions a JOIN members m ON m.id=a.member_id JOIN member_action_versions av ON av.token_hash=a.token_hash JOIN member_identity_versions iv ON iv.member_id=a.member_id AND iv.deleted=0 AND iv.version=av.version JOIN member_sessions s ON s.member_id=a.member_id AND s.token_hash=a.session_hash WHERE a.token_hash=? AND a.stage=? AND a.expires_at>? AND (s.expires_at=0 OR s.expires_at>?) AND m.source_active=1 AND lower(m.email)=a.old_email AND m.login=a.old_login AND (CASE WHEN a.stage='new' THEN a.new_value ELSE a.old_email END)=?`,digest(message.raw),message.purpose==='account-new'?'new':'current',now,now,message.email):one('SELECT token_hash FROM member_auth_tokens WHERE token_hash=? AND purpose=? AND email=? AND expires_at>?',digest(message.raw),message.purpose,message.email,now);
}
// Synchronous enqueue only. Call within the capability's transaction; never start transport here.
export function queueMemberEmail(email,purpose,raw,{now=Math.floor(Date.now()/1000)}={}){
 if(!memberMailConfigured())throw new Error('Member email delivery is not configured');
 if(!['register','reset','account-current','account-new'].includes(purpose)||!/^[a-f0-9]{64}$/.test(raw))throw new Error('Invalid member email job');
 if(Number(one("SELECT COUNT(*) n FROM member_mail_outbox WHERE status='pending' AND expires_at>?",now).n)>=500)throw Object.assign(new Error('Member email queue is full'),{code:'MAIL_QUEUE_FULL'});
 const hint=String(email).replace(/^(.).*@(.).*$/, '$1***@$2***');
 const row=run('INSERT INTO member_mail_outbox(payload,expires_at,available_at,created_at,updated_at,purpose,recipient_hint) VALUES(?,?,?,?,?,?,?)',encrypt({email,purpose,raw}),now+(purpose==='register'?86400:1800),now,now,now,purpose,hint);
 return Number(row.lastInsertRowid);
}
function finish(job,status,code,now){
 const result=run("UPDATE member_mail_outbox SET status=?,payload='',error_code=?,lease_until=0,lease_owner='',updated_at=? WHERE id=? AND lease_owner=? AND status='pending'",status,code,now,job.id,job.lease_owner);
 if(result.changes)event(job.id,status,code,now);
}
export async function drainMemberMail({deliver=sendMemberEmail,now=Math.floor(Date.now()/1000),signal}={}){
 if(sending||!memberMailConfigured()||signal?.aborted)return false;
 sending=true;let job,renew;
 try{
  job=transaction(()=>{
   const expired=all("SELECT id FROM member_mail_outbox WHERE status IN ('pending','failed') AND expires_at<=? LIMIT 100",now);
   for(const row of expired){run("UPDATE member_mail_outbox SET status='expired',payload='',lease_until=0,lease_owner='',error_code='expired',updated_at=? WHERE id=?",now,row.id);event(row.id,'expired','expired',now);}
   run("DELETE FROM member_mail_outbox WHERE id IN (SELECT id FROM member_mail_outbox WHERE status NOT IN ('pending','failed') AND updated_at<? ORDER BY id LIMIT 100)",now-30*86400);
   run("DELETE FROM member_mail_outbox WHERE id IN (SELECT id FROM member_mail_outbox WHERE status IN ('sent','expired','cancelled') AND id NOT IN (SELECT id FROM member_mail_outbox WHERE status IN ('sent','expired','cancelled') ORDER BY id DESC LIMIT 2000) LIMIT 100)");
   const candidate=one("SELECT * FROM member_mail_outbox WHERE status='pending' AND expires_at>? AND available_at<=? AND lease_until<=? ORDER BY expires_at,id LIMIT 1",now,now,now);
   if(!candidate)return null;
   if(candidate.attempts>=5){run("UPDATE member_mail_outbox SET status='failed',error_code='worker-interrupted',lease_until=0,lease_owner='',updated_at=? WHERE id=?",now,candidate.id);event(candidate.id,'failed','worker-interrupted',now);return null;}
   const owner=randomUUID();run('UPDATE member_mail_outbox SET lease_owner=?,lease_until=?,attempts=attempts+1,updated_at=? WHERE id=?',owner,now+90,now,candidate.id);
   return {...candidate,attempts:Number(candidate.attempts)+1,lease_owner:owner};
  });
  if(!job)return false;
  renew=setInterval(()=>{try{run("UPDATE member_mail_outbox SET lease_until=? WHERE id=? AND lease_owner=? AND status='pending'",Math.floor(Date.now()/1000)+90,job.id,job.lease_owner);}catch{}},15000);renew.unref();
  try{
   const message=decrypt(job.payload);
   if(!valid(message,now)){transaction(()=>finish(job,'cancelled','revoked',now));return true;}
   // Stable Message-ID reduces duplicates after an ambiguous SMTP acceptance/crash.
   await deliver(message.email,message.purpose,message.raw,{signal,expiresAt:job.expires_at,messageId:`<arena-mail-${job.id}-${digest(message.raw).slice(0,16)}@arenaturka.com>`});
   transaction(()=>finish(job,'sent','',now));
  }catch{
   transaction(()=>{
    const failed=job.attempts>=5;
    const result=run("UPDATE member_mail_outbox SET available_at=?,lease_until=0,lease_owner='',status=?,error_code='delivery-failed',updated_at=? WHERE id=? AND lease_owner=? AND status='pending'",Math.min(job.expires_at-1,now+Math.min(900,30*2**job.attempts)),failed?'failed':'pending',now,job.id,job.lease_owner);
    if(result.changes)event(job.id,failed?'failed':'retry-scheduled','delivery-failed',now);
   });
   console.error('Üyelik e-postası gönderilemedi; kuyruk kaydı güncellendi.');
  }
  return true;
 }finally{clearInterval(renew);sending=false;}
}
export function retryMemberMail(id,now=Math.floor(Date.now()/1000)){
 if(!Number.isSafeInteger(id)||id<1)return {error:'Geçersiz e-posta işlemi.',status:400};
 return transaction(()=>{
  const row=one('SELECT * FROM member_mail_outbox WHERE id=?',id);
  if(!row)return {error:'E-posta işlemi bulunamadı.',status:404};
  if(row.status!=='failed'||row.expires_at<=now)return {error:'Bu işlem yeniden denenemez. Süresi dolan bağlantıyı kullanıcı yeniden istemeli.',status:409};
  if(!memberMailConfigured())return {error:'E-posta gönderimi yapılandırılmamış.',status:503};
  let message;try{message=decrypt(row.payload);}catch{return {error:'E-posta kaydı okunamadı. Kullanıcı yeni bağlantı istemeli.',status:409};}
  if(!valid(message,now)){run("UPDATE member_mail_outbox SET status='cancelled',payload='',error_code='revoked',updated_at=? WHERE id=?",now,id);event(id,'cancelled','revoked',now);return {error:'Bağlantı artık geçerli değil. Kullanıcı yeni bağlantı istemeli.',status:409};}
  if(Number(one("SELECT COUNT(*) n FROM member_mail_outbox WHERE status='pending' AND expires_at>?",now).n)>=500)return {error:'E-posta kuyruğu dolu. Biraz sonra yeniden deneyin.',status:503};
  run("UPDATE member_mail_outbox SET status='pending',attempts=0,available_at=?,lease_until=0,lease_owner='',error_code='',retry_count=retry_count+1,updated_at=? WHERE id=?",now,now,id);event(id,'manual-retry','',now);return {saved:true};
 });
}
/** @typedef {{id:number,purpose:string,recipient_hint:string,status:string,attempts:number,retry_count:number,available_at:number,expires_at:number,error_code:string,created_at:number,updated_at:number,lease_until:number}} MailStatusRow */
export function mailQueueStatus(now=Math.floor(Date.now()/1000)){
 const state=one('SELECT * FROM member_mail_worker_state WHERE id=1'),worker={healthy:!!state&&Date.now()-Number(state.heartbeat)<20000,configured:!!state?.configured};
 const counts=Object.fromEntries(['pending','failed','sent','expired','cancelled'].map(status=>[status,Number(one('SELECT COUNT(*) n FROM member_mail_outbox WHERE status=?',status).n)]));
 counts.retrying=Number(one("SELECT COUNT(*) n FROM member_mail_outbox WHERE status='pending' AND error_code<>''").n);
 const rows=/** @type {MailStatusRow[]} */(all("SELECT id,purpose,recipient_hint,status,attempts,retry_count,available_at,expires_at,error_code,created_at,updated_at,lease_until FROM member_mail_outbox ORDER BY CASE status WHEN 'failed' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END,id DESC LIMIT 50")).map(row=>({...row,retryable:row.status==='failed'&&Number(row.expires_at)>now}));
 return {worker,counts,rows};
}
