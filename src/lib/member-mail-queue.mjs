import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {db,one,run} from './db.mjs';
import {digest} from './core.mjs';
import {memberMailConfigured,sendMemberEmail} from './member-mail.mjs';

// Keep capabilities encrypted with a stable server-only key, separate from SMTP.
db.exec(`CREATE TABLE IF NOT EXISTS member_mail_outbox(id INTEGER PRIMARY KEY AUTOINCREMENT,payload TEXT NOT NULL,expires_at INTEGER NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,available_at INTEGER NOT NULL,lease_until INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'pending',error_code TEXT NOT NULL DEFAULT '');`);
const key=()=>Buffer.from(process.env.MEMBER_MAIL_QUEUE_KEY,'hex');
let sending=false;
function encrypt(message){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),iv);
 const data=Buffer.concat([cipher.update(JSON.stringify(message),'utf8'),cipher.final()]);
 return JSON.stringify({iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:data.toString('base64')});
}
function decrypt(payload){
 const value=JSON.parse(payload),cipher=createDecipheriv('aes-256-gcm',key(),Buffer.from(value.iv,'base64'));
 cipher.setAuthTag(Buffer.from(value.tag,'base64'));
 return JSON.parse(Buffer.concat([cipher.update(Buffer.from(value.data,'base64')),cipher.final()]).toString());
}
export function queueMemberEmail(email,purpose,raw,{schedule=true,now=Math.floor(Date.now()/1000)}={}){
 if(!memberMailConfigured())throw new Error('Member email delivery is not configured');
 if(!['register','reset','account-current','account-new'].includes(purpose)||!/^[a-f0-9]{64}$/.test(raw))throw new Error('Invalid member email job');
 if(Number(one("SELECT COUNT(*) n FROM member_mail_outbox WHERE status='pending'").n)>=500)throw new Error('Member email queue is full');
 run('INSERT INTO member_mail_outbox(payload,expires_at,available_at) VALUES(?,?,?)',encrypt({email,purpose,raw}),now+(purpose==='register'?86400:1800),now);
 if(schedule)setTimeout(()=>{void drainMemberMail().catch(()=>console.error('Üyelik e-posta kuyruğu okunamadı.'));},0).unref();
}
export async function drainMemberMail({deliver=sendMemberEmail,now=Math.floor(Date.now()/1000)}={}){
 if(sending||!memberMailConfigured())return;
 sending=true;
 try{
  run('DELETE FROM member_mail_outbox WHERE expires_at<=?',now);
  const job=one("SELECT * FROM member_mail_outbox WHERE status='pending' AND available_at<=? AND lease_until<=? ORDER BY id LIMIT 1",now,now);
  if(!job)return;
  if(!run('UPDATE member_mail_outbox SET lease_until=? WHERE id=? AND lease_until<=?',now+90,job.id,now).changes)return;
  try{
   const message=decrypt(job.payload);
   // A resend, password change or completed verification may revoke a queued link.
   const valid=message.purpose.startsWith('account-')?one(`SELECT a.token_hash FROM member_account_actions a JOIN members m ON m.id=a.member_id JOIN member_sessions s ON s.member_id=a.member_id AND s.token_hash=a.session_hash WHERE a.token_hash=? AND a.stage=? AND a.expires_at>? AND (s.expires_at=0 OR s.expires_at>?) AND m.source_active=1 AND lower(m.email)=a.old_email AND m.login=a.old_login AND (CASE WHEN a.stage='new' THEN a.new_value ELSE a.old_email END)=?`,digest(message.raw),message.purpose==='account-new'?'new':'current',now,now,message.email):one('SELECT token_hash FROM member_auth_tokens WHERE token_hash=? AND purpose=? AND email=? AND expires_at>?',digest(message.raw),message.purpose,message.email,now);
   if(!valid){
    run('DELETE FROM member_mail_outbox WHERE id=?',job.id);return;
   }
   await deliver(message.email,message.purpose,message.raw);
   run('DELETE FROM member_mail_outbox WHERE id=?',job.id);
  }catch{
   const attempts=Number(job.attempts)+1;
   run('UPDATE member_mail_outbox SET attempts=?,available_at=?,lease_until=0,status=?,error_code=? WHERE id=?',attempts,now+Math.min(3600,30*2**attempts),attempts>=5?'failed':'pending','delivery-failed',job.id);
   console.error('Üyelik e-postası gönderilemedi; kuyruk kaydı güncellendi.');
  }
 }finally{sending=false;}
}
// Durable retries resume after a process restart. Timers never keep shutdown alive.
if(memberMailConfigured()){
 setInterval(()=>{void drainMemberMail().catch(()=>console.error('Üyelik e-posta kuyruğu okunamadı.'));},5000).unref();
 setTimeout(()=>{void drainMemberMail().catch(()=>console.error('Üyelik e-posta kuyruğu okunamadı.'));},0).unref();
}
