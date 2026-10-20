import {checkMemberVersion,identityActor,clearIdentityActor} from './member-identity.mjs';
import {db,one,run} from './db.mjs';
import {token,digest,safeEqual} from './core.mjs';
import {normalizeMemberEmail,validMemberEmail,limitMemberAuth} from './member-credentials.mjs';
import {queueMemberEmail} from './member-mail-queue.mjs';
import {memberMailConfigured} from './member-mail.mjs';

const invalid=()=>({status:400,error:'Bağlantı geçersiz, süresi dolmuş veya hesabın değişmiş. Hesabım sayfasından yeniden başlat.'});
export const validMemberLogin=value=>/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,39}$/.test(value);
export function liveAccountSession(member,now=Math.floor(Date.now()/1000)){
 return member&&one('SELECT m.*,s.token_hash,s.csrf FROM members m JOIN member_sessions s ON s.member_id=m.id WHERE m.id=? AND m.source_active=1 AND s.token_hash=? AND (s.expires_at=0 OR s.expires_at>?)',member.member_id,member.token_hash,now);
}
function permitted(context,form,now){
 const {request,url,locals}=context,live=liveAccountSession(locals.member,now);
 return request.headers.get('origin')===url.origin&&live&&safeEqual(String(form.get('csrf')||''),live.csrf)?live:null;
}
function issue(member,action,stage,newValue,now,version){
 const raw=token();
 run('INSERT INTO member_account_actions VALUES(?,?,?,?,?,?,?,?,?)',digest(raw),member.id,member.token_hash,action,stage,normalizeMemberEmail(member.email),member.login,newValue,now+1800);
 run('INSERT INTO member_action_versions VALUES(?,?)',digest(raw),version);
 return raw;
}
export function accountAction(raw,member,now=Math.floor(Date.now()/1000)){
 if(!/^[a-f0-9]{64}$/.test(raw||''))return null;
 const live=liveAccountSession(member,now);if(!live)return null;
 return one('SELECT a.*,v.version identity_version FROM member_account_actions a LEFT JOIN member_action_versions v ON v.token_hash=a.token_hash WHERE a.token_hash=? AND member_id=? AND session_hash=? AND old_email=? AND old_login=? AND expires_at>?',digest(raw),live.id,live.token_hash,normalizeMemberEmail(live.email),live.login,now)||null;
}
export function requestAccountAction(context,form,{send=queueMemberEmail,mailReady=memberMailConfigured(),now=Math.floor(Date.now()/1000),transaction=true}={}){
 const member=permitted(context,form,now);if(!member)return {status:403,error:'Oturum doğrulanamadı. Yeniden giriş yap.'};
 const action=String(form.get('action')||'').replace(/^request-/,'');
 if(!['email','username','close'].includes(action))return invalid();
 if(!limitMemberAuth('account-action:'+member.id,5,900,now))return {status:429,error:'Çok fazla deneme. 15 dakika sonra tekrar dene.'};
 if(!mailReady||!validMemberEmail(normalizeMemberEmail(member.email)))return {status:503,error:'Onay e-postası şu anda gönderilemiyor. Lütfen daha sonra tekrar dene veya destek iste.'};
 const value=action==='email'?normalizeMemberEmail(form.get('email')):action==='username'?String(form.get('login')||'').trim():'';
 if(action==='email'&&(!validMemberEmail(value)||value===normalizeMemberEmail(member.email)))return {status:400,error:'Mevcut adresinden farklı, geçerli bir e-posta adresi gir.'};
 if(action==='username'&&(!validMemberLogin(value)||value.toLowerCase()===member.login.toLowerCase()))return {status:400,error:'Farklı bir kullanıcı adı gir. 3 ile 40 karakter; Latin harfleri, rakam, nokta, tire veya alt çizgi kullan.'};
 if(action==='close'&&form.get('understood')!=='1')return {status:400,error:'Hesap kapatma açıklamasını okuyup onayla.'};
 if(transaction)db.exec('BEGIN IMMEDIATE');
 try{
  const conflict=checkMemberVersion(member.id,form.get('version'));
  if(conflict){if(transaction)db.exec('ROLLBACK');return conflict;}
  if(!liveAccountSession(context.locals.member,now)){if(transaction)db.exec('ROLLBACK');return invalid();}
  run('DELETE FROM member_account_actions WHERE member_id=? OR expires_at<=?',member.id,now);
  const raw=issue(member,action,'current',value,now,Number(form.get('version')));
  send(normalizeMemberEmail(member.email),'account-current',raw,{now});
  if(transaction)db.exec('COMMIT');return {status:303,saved:'onay-epostasi'};
 }catch{if(transaction)db.exec('ROLLBACK');return {status:503,error:'Onay isteği kaydedilemedi. Lütfen yeniden dene.'};}
}
export function confirmAccountAction(context,form,{send=queueMemberEmail,mailReady=memberMailConfigured(),now=Math.floor(Date.now()/1000),transaction=true}={}){
 const member=permitted(context,form,now);if(!member)return {status:403,error:'Oturum doğrulanamadı. Yeniden giriş yap.'};
 if(!limitMemberAuth('account-confirm:'+member.id,20,900,now))return {status:429,error:'Çok fazla deneme. 15 dakika sonra tekrar dene.'};
 const row=accountAction(String(form.get('token')||''),context.locals.member,now);if(!row)return invalid();
 if(row.action==='close'&&form.get('confirmation')!=='HESABIMI KAPAT')return {status:400,error:'Onay alanına HESABIMI KAPAT yaz.'};
 if(transaction)db.exec('BEGIN IMMEDIATE');
 try{
  // Recheck capability, identity and session inside the same transaction as mutation.
  if(!accountAction(String(form.get('token')||''),context.locals.member,now)){if(transaction)db.exec('ROLLBACK');return invalid();}
  const conflict=checkMemberVersion(member.id,row.identity_version);
  if(conflict||String(form.get('version')||'')!==String(row.identity_version)){if(transaction)db.exec('ROLLBACK');return conflict||{status:409,conflict:true,error:'Hesap işleminin sürümü geçersiz. Hesabım sayfasından yeniden başlat.'};}
  identityActor('member:'+member.id,'account-'+row.action);
  if(row.action==='email'&&row.stage==='current'){
   if(!mailReady){if(transaction)db.exec('ROLLBACK');return {status:503,error:'E-posta gönderimi şu anda kullanılamıyor. Daha sonra tekrar dene.'};}
   const raw=issue(member,'email','new',row.new_value,now,row.identity_version);
   try{send(row.new_value,'account-new',raw,{now});}catch{if(transaction)db.exec('ROLLBACK');return {status:503,error:'Onay e-postası kaydedilemedi. Daha sonra yeniden dene.'};}
   run('DELETE FROM member_account_actions WHERE token_hash=?',row.token_hash);
   clearIdentityActor();if(transaction)db.exec('COMMIT');return {status:303,to:'/hesabim?kaydedildi=yeni-eposta'};
  }
  if(row.action==='email'){
   if(one('SELECT id FROM members WHERE lower(email)=? AND id<>?',row.new_value,member.id)){if(transaction)db.exec('ROLLBACK');return {status:409,error:'Bu adres kullanılamıyor. Başka bir adresle yeniden başlat.'};}
   run('UPDATE members SET email=? WHERE id=?',row.new_value,member.id);
   run('UPDATE member_credentials SET verified_email=?,verified_at=? WHERE member_id=?',row.new_value,now,member.id);
   // A changed address must not silently inherit an unrelated Google identity.
   run('DELETE FROM google_accounts WHERE member_id=?',member.id);
  }else if(row.action==='username'){
   if(one('SELECT id FROM members WHERE lower(login)=lower(?) AND id<>?',row.new_value,member.id)||one('SELECT member_id FROM member_login_history WHERE login=? COLLATE NOCASE',row.new_value)){if(transaction)db.exec('ROLLBACK');return {status:409,error:'Bu kullanıcı adı kullanılamıyor. Başka bir adla yeniden başlat.'};}
   run('INSERT INTO member_login_history VALUES(?,?)',member.login,member.id);
   run('UPDATE members SET login=? WHERE id=?',row.new_value,member.id);
  }else if(row.action==='close'){
   if(member.role==='admin'&&Number(one("SELECT COUNT(*) n FROM members WHERE role='admin' AND source_active=1").n)<=1){if(transaction)db.exec('ROLLBACK');return {status:409,error:'Son yönetici hesabı kapatılamaz. Önce başka bir üyeye yönetici yetkisi ver.'};}
   run('INSERT INTO member_login_history VALUES(?,?)',member.login,member.id);
   run("UPDATE members SET login=?,display_name='Kapatılmış hesap',email='',role='member',source_active=0,assigned_group_id=NULL WHERE id=?",'closed-'+member.id+'-'+token().slice(0,12),member.id);
   run("UPDATE comments SET author_name='Kapatılmış hesap' WHERE author_id=?",member.id);
   run("UPDATE guest_comments SET author_name='Kapatılmış hesap',author_email='' WHERE member_id=?",member.id);
   run('DELETE FROM member_credentials WHERE member_id=?',member.id);
   run('DELETE FROM google_accounts WHERE member_id=?',member.id);
   run('DELETE FROM member_terms WHERE member_id=?',member.id);
  }
  run('DELETE FROM member_auth_tokens WHERE member_id=? OR email=?',member.id,row.old_email);
  run('DELETE FROM member_account_actions WHERE member_id=?',member.id);
  run('DELETE FROM member_sessions WHERE member_id=?',member.id);
  clearIdentityActor();if(transaction)db.exec('COMMIT');
  context.cookies?.delete('arena_member',{path:'/'});
  return {status:303,to:row.action==='close'?'/giris?durum=kapandi':'/giris?durum='+ (row.action==='email'?'eposta-degisti':'kullanici-adi')};
 }catch(error){if(transaction)db.exec('ROLLBACK');throw error;}
}
