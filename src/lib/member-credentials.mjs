import {likeVisitorHash,LIKE_COOKIE} from './post-likes.mjs';
import {databaseFailure,retryDatabaseWrite} from './database-admission.mjs';
import {writeDatabase} from './db-write.mjs';
import {runPassword,passwordFailure,checkPasswordRequest} from './password-pool.mjs';
import {identityActor,clearIdentityActor} from './member-identity.mjs';
import {db,one,all,run,setting} from './db.mjs';
import {token,digest,safeEqual} from './core.mjs';
import {cookieOptions,memberCookieOptions,createMemberSession,safeReturn} from './member-auth.mjs';
import {memberMailConfigured} from './member-mail.mjs';
import {queueMemberEmail} from './member-mail-queue.mjs';


export const registrationOpen=()=>setting('member_registration_enabled','0')==='1';
export const normalizeMemberEmail=value=>String(value||'').trim().toLowerCase();
export const validMemberEmail=value=>value.length<=254&&/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(value)&&!value.startsWith('.')&&!value.split('@')[0].endsWith('.')&&!value.split('@')[0].includes('..');
export const validMemberPassword=value=>typeof value==='string'&&value.length>=12&&value.length<=128;
export const hashMemberPassword=(password,options)=>runPassword('hash-member',{password},options);
export const checkMemberPassword=(password,stored,options)=>runPassword('verify-member',{password:String(password||'').slice(0,128),stored},options);
export function memberFormToken(cookies){
 let raw=cookies.get('arena_auth_form')?.value;
 if(!/^[a-f0-9]{64}$/.test(raw||'')){raw=token();cookies.set('arena_auth_form',raw,{...cookieOptions,maxAge:3600});}
 return raw;
}
export function limitMemberAuth(key,maximum=10,window=900,now=Math.floor(Date.now()/1000)){
 run('DELETE FROM member_auth_limits WHERE window_start<?',now-86400);
 const hashed=digest(key),row=one('SELECT * FROM member_auth_limits WHERE key=?',hashed);
 if(row&&row.window_start>now-window&&Number(row.count)>=maximum)return false;
 run('INSERT INTO member_auth_limits VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN window_start<=? THEN 1 ELSE count+1 END,window_start=CASE WHEN window_start<=? THEN ? ELSE window_start END',hashed,now,now-window,now-window,now);
 return true;
}
export function memberToken(raw,purpose,now=Math.floor(Date.now()/1000)){
 if(!/^[a-f0-9]{64}$/.test(raw||''))return null;
 return one('SELECT * FROM member_auth_tokens WHERE token_hash=? AND purpose=? AND expires_at>?',digest(raw),purpose,now)||null;
}
export function googleSignup(raw,now=Math.floor(Date.now()/1000)){
 return /^[a-f0-9]{64}$/.test(raw||'')?one('SELECT * FROM member_google_pending WHERE token_hash=? AND expires_at>?',digest(raw),now):null;
}
export function beginGoogleSignup(payload,returnTo,now=Math.floor(Date.now()/1000)){
 const email=normalizeMemberEmail(payload.email);
 if(!registrationOpen()||payload.email_verified!==true||!validMemberEmail(email)||!payload.sub||(!email.endsWith('@gmail.com')&&!payload.hd)||one('SELECT 1 FROM google_accounts WHERE subject=?',payload.sub)||one('SELECT id FROM members WHERE lower(email)=?',email))return null;
 const raw=token();run('DELETE FROM member_google_pending WHERE expires_at<=?',now);
 run('INSERT INTO member_google_pending VALUES(?,?,?,?,?)',digest(raw),payload.sub,email,safeReturn(returnTo),now+600);return raw;
}
function issueToken(purpose,email,memberId,payload,now){
 const raw=token();run('DELETE FROM member_auth_tokens WHERE expires_at<=? OR (email=? AND purpose=?)',now,email,purpose);
 run('INSERT INTO member_auth_tokens VALUES(?,?,?,?,?,?)',digest(raw),purpose,memberId,email,JSON.stringify(payload),now+(purpose==='register'?86400:1800));return raw;
}
const notice={status:303,to:'/giris?durum=eposta'};
const mailUnavailable={status:503,error:'E-posta isteği kaydedilemedi. Lütfen daha sonra yeniden dene.'};
async function saveEntryMail(purpose,email,payload,eligible,send,now,passwordOptions={}){
 return retryDatabaseWrite(()=>{
 db.exec('BEGIN IMMEDIATE');
 try{
  checkPasswordRequest(passwordOptions.signal,passwordOptions.deadline);
  const target=eligible();
  const raw=target?issueToken(purpose,email,target.id??null,payload,now):token();
  const queued=send(email,purpose,raw,{now});
  if(queued&&typeof queued.then==='function'){void queued.catch(()=>{});throw new Error('Enqueue must be synchronous');}
  // Probe the identical encrypted outbox write for unknown/existing addresses,
  // then discard it before commit. No account-enumeration or unwanted email.
  if(!target&&send===queueMemberEmail)run('DELETE FROM member_mail_outbox WHERE id=?',queued);
  db.exec('COMMIT');return purpose==='reset'?{status:303,to:'/parolami-unuttum?durum=eposta'}:notice;
 }catch(error){db.exec('ROLLBACK');if(passwordFailure(error)||databaseFailure(error))throw error;console.error('Üyelik e-posta isteği kaydedilemedi.');return mailUnavailable;}
 },passwordOptions);
}

export async function submitMemberEntry(context,form,options={}){
 try{return await handleMemberEntry(context,form,options);}catch(error){const result=passwordFailure(error)||databaseFailure(error);if(result)return result;throw error;}
}
async function handleMemberEntry(context,form,{send=queueMemberEmail,mailReady=memberMailConfigured(),now=Math.floor(Date.now()/1000)}={}){
 const {request,url,cookies}=context,csrf=cookies.get('arena_auth_form')?.value;
 if(request.headers.get('origin')!==url.origin||!csrf||!safeEqual(String(form.get('csrf')||''),csrf))return {status:403,error:'İstek doğrulanamadı. Sayfayı yenileyip tekrar dene.'};
 const passwordOptions={signal:request.signal,deadline:Date.now()+3000};
 checkPasswordRequest(request.signal);
 const action=String(form.get('action')||''),email=normalizeMemberEmail(form.get('email')),password=String(form.get('password')||'');
 if(!await writeDatabase(()=>limitMemberAuth('ip:'+(request.headers.get('x-real-ip')||'local'),30,900,now),passwordOptions))return {status:429,error:'Çok fazla deneme yapıldı. 15 dakika sonra tekrar dene.'};
 if(['login','register','forgot'].includes(action)&&!validMemberEmail(email))return {status:400,error:'Geçerli bir e-posta adresi gir.'};
 if(['login','register','forgot'].includes(action)&&!await writeDatabase(()=>limitMemberAuth(action+':'+email,action==='login'?10:5,900,now),passwordOptions))return {status:429,error:'Çok fazla deneme yapıldı. 15 dakika sonra tekrar dene.'};
 if(action==='google-register'){
  const pending=googleSignup(cookies.get('arena_google_signup')?.value,now);
  if(!registrationOpen()||!pending)return {status:400,error:'Google doğrulamanın süresi doldu. Google ile yeniden devam et.'};
  const login=String(form.get('login')||'').trim(),name=String(form.get('display_name')||'').trim().normalize('NFC');
  if(!/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,39}$/.test(login)||name.length<2||name.length>60||/[\u0000-\u001f\u007f]/.test(name))return {status:400,error:'Geçerli bir kullanıcı adı ve görünen ad gir.'};
  if(form.get('terms')!=='1')return {status:400,error:'Devam etmek için kullanım koşullarını kabul etmelisin.'};
  return await retryDatabaseWrite(()=>{
  db.exec('BEGIN IMMEDIATE');
  try{
   checkPasswordRequest(request.signal,passwordOptions.deadline);
   if(!registrationOpen()||!googleSignup(cookies.get('arena_google_signup')?.value)||one('SELECT id FROM members WHERE lower(email)=? OR lower(login)=lower(?)',pending.email,login)||one('SELECT member_id FROM member_login_history WHERE login=? COLLATE NOCASE',login)||one('SELECT subject FROM google_accounts WHERE subject=?',pending.subject)){db.exec('ROLLBACK');return {status:409,error:'Bu üyelik bilgileri artık kullanılamıyor. Giriş yapmayı veya başka bir kullanıcı adı seçmeyi dene.'};}
   identityActor('registration','google-register');
   const result=run("INSERT INTO members(login,display_name,email,registered_at,role,source_active) VALUES(?,?,?,?,'member',1)",login,name,pending.email,now),id=Number(result.lastInsertRowid);
   run('INSERT INTO google_accounts VALUES(?,?,?)',pending.subject,id,now);run("INSERT INTO member_terms VALUES(?,?,'google')",id,now);
   run('DELETE FROM member_google_pending WHERE token_hash=?',pending.token_hash);clearIdentityActor();const session=createMemberSession(id,undefined,{visitorHash:likeVisitorHash(cookies)});db.exec('COMMIT');
   cookies.delete('arena_google_signup',{path:'/'});cookies.delete(LIKE_COOKIE,{path:'/'});cookies.set('arena_member',session,memberCookieOptions);
   return {status:303,to:safeReturn(pending.return_to)};
  }catch(error){db.exec('ROLLBACK');throw error;}
  },passwordOptions);
 }
 if(action==='login'){
  const matches=all('SELECT m.*,c.password_hash,c.verified_email FROM members m LEFT JOIN member_credentials c ON c.member_id=m.id WHERE lower(m.email)=?',email);
  const member=matches.length===1?matches[0]:null,valid=await checkMemberPassword(password,member?.password_hash,passwordOptions);
  if(!valid||password.length>128||!member||member.source_active!==1||member.verified_email!==email)return {status:401,error:'E-posta veya parola hatalı. İlk kez e-posta ile giriş yapıyorsan “Parolamı unuttum” bağlantısıyla parola belirleyebilirsin.'};
  checkPasswordRequest(request.signal,passwordOptions.deadline);
  // Password replacement can run while scrypt is pending. Bind issuance to the
  // current credential under the same write transaction as session insertion.
  let raw;
  const result=await retryDatabaseWrite(()=>{
  db.exec('BEGIN IMMEDIATE');
  try{
   checkPasswordRequest(request.signal,passwordOptions.deadline);
   const current=one('SELECT m.id FROM members m JOIN member_credentials c ON c.member_id=m.id WHERE m.id=? AND m.source_active=1 AND lower(m.email)=? AND c.verified_email=? AND c.password_hash=?',member.id,email,email,member.password_hash);
   if(!current){db.exec('ROLLBACK');return {status:401,error:'E-posta veya parola hatalı. Yeniden giriş yapmayı dene.'};}
   raw=createMemberSession(member.id,undefined,{adminVerified:true,visitorHash:likeVisitorHash(cookies)});db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
  },passwordOptions);if(result)return result;
  cookies.delete(LIKE_COOKIE,{path:'/'});cookies.set('arena_member',raw,memberCookieOptions);
  cookies.delete('arena_google_signup',{path:'/'});
  return {status:303,to:safeReturn(form.get('sonraki')||'/')};
 }
 if(action==='register'){
  if(!registrationOpen())return {status:403,error:'Yeni üyelik şu anda kapalı.'};
  if(!mailReady)return {status:503,error:'E-posta gönderimi şu anda kullanılamıyor. Lütfen daha sonra tekrar dene.'};
  const login=String(form.get('login')||'').trim(),display_name=String(form.get('display_name')||'').trim().normalize('NFC');
  if(!/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,39}$/.test(login))return {status:400,error:'Kullanıcı adın 3 ile 40 karakter arasında olmalı; harf, rakam, nokta, tire veya alt çizgi kullan.'};
  if(display_name.length<2||display_name.length>60||/[\u0000-\u001f\u007f]/.test(display_name))return {status:400,error:'Görünen adın 2 ile 60 karakter arasında olmalı.'};
  if(!validMemberPassword(password))return {status:400,error:'Parolan 12 ile 128 karakter arasında olmalı.'};
  if(form.get('terms')!=='1')return {status:400,error:'Devam etmek için kullanım koşullarını kabul etmelisin.'};
  const password_hash=await hashMemberPassword(password,passwordOptions);
  checkPasswordRequest(request.signal,passwordOptions.deadline);
  if((one('SELECT id FROM members WHERE lower(login)=lower(?)',login)||one('SELECT member_id FROM member_login_history WHERE login=? COLLATE NOCASE',login)))return {status:409,error:'Bu kullanıcı adı kullanılıyor. Başka bir kullanıcı adı seç.'};
  return saveEntryMail('register',email,{login,display_name,password_hash,terms_at:now},()=>one('SELECT id FROM members WHERE lower(email)=?',email)?null:{},send,now,passwordOptions);
 }
 if(action==='forgot'){
  if(!mailReady)return {status:503,error:'E-posta gönderimi şu anda kullanılamıyor. Lütfen daha sonra tekrar dene.'};
  return saveEntryMail('reset',email,{},()=>{const matches=all('SELECT id,source_active FROM members WHERE lower(email)=?',email);return matches.length===1&&matches[0].source_active===1?matches[0]:null;},send,now,passwordOptions);
 }
 if(action==='verify'||action==='reset'){
  const purpose=action==='verify'?'register':'reset',row=memberToken(form.get('token'),purpose,now);
  if(!row)return {status:400,error:'Bağlantının süresi dolmuş veya daha önce kullanılmış. Yeni bir bağlantı iste.'};
  if(action==='reset'&&!validMemberPassword(password))return {status:400,error:'Parolan 12 ile 128 karakter arasında olmalı.'};
  const hash=action==='reset'?await hashMemberPassword(password,passwordOptions):null;
  checkPasswordRequest(request.signal,passwordOptions.deadline);
  return await retryDatabaseWrite(()=>{
  db.exec('BEGIN IMMEDIATE');
  try{
   checkPasswordRequest(request.signal,passwordOptions.deadline);
   // Recheck after password hashing and consume atomically with the account update.
   if(!memberToken(form.get('token'),purpose)){db.exec('ROLLBACK');return {status:400,error:'Bağlantı artık geçerli değil. Yeni bir bağlantı iste.'};}
   identityActor(action==='verify'?'registration':'member:'+row.member_id,action==='verify'?'email-register':'password-reset');
   if(action==='verify'){
    if(!registrationOpen()){db.exec('ROLLBACK');return {status:403,error:'Yeni üyelik şu anda kapalı.'};}
    const data=JSON.parse(row.payload);
    if(one('SELECT id FROM members WHERE lower(email)=? OR lower(login)=lower(?)',row.email,data.login)||one('SELECT member_id FROM member_login_history WHERE login=? COLLATE NOCASE',data.login)){db.exec('ROLLBACK');return {status:409,error:'Bu üyelik bilgileri artık kullanılamıyor. Giriş yapmayı veya yeniden kayıt olmayı dene.'};}
    const result=run("INSERT INTO members(login,display_name,email,registered_at,role,source_active) VALUES(?,?,?,?,'member',1)",data.login,data.display_name,row.email,now);
    run('INSERT INTO member_credentials VALUES(?,?,?,?)',Number(result.lastInsertRowid),data.password_hash,row.email,now);
    run("INSERT INTO member_terms VALUES(?,?,'email')",Number(result.lastInsertRowid),data.terms_at);
   }else{
    const member=one('SELECT id,email,source_active FROM members WHERE id=?',row.member_id);
    if(!member||member.source_active!==1||normalizeMemberEmail(member.email)!==row.email){db.exec('ROLLBACK');return {status:400,error:'Bağlantı artık geçerli değil. Yeni bir bağlantı iste.'};}
    run('INSERT INTO member_credentials VALUES(?,?,?,?) ON CONFLICT(member_id) DO UPDATE SET password_hash=excluded.password_hash,verified_email=excluded.verified_email,verified_at=excluded.verified_at',member.id,hash,row.email,now);
    run('DELETE FROM member_sessions WHERE member_id=?',member.id);
    run('DELETE FROM member_account_actions WHERE member_id=?',member.id);
   }
   run('DELETE FROM member_auth_tokens WHERE email=?',row.email);clearIdentityActor();db.exec('COMMIT');
   return {status:303,to:action==='verify'?'/giris?durum=dogrulandi':'/giris?durum=parola'};
  }catch(error){db.exec('ROLLBACK');throw error;}
  },passwordOptions);
 }
 return {status:400,error:'Geçersiz işlem.'};
}
