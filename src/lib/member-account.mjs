import {avatarPreset} from './avatar-presets.mjs';
import {databaseFailure,retryDatabaseWrite} from './database-admission.mjs';
import {writeDatabase} from './db-write.mjs';
import {passwordFailure,checkPasswordRequest} from './password-pool.mjs';
import {withMemberWrite,checkMemberVersion,identityActor,clearIdentityActor} from './member-identity.mjs';
import {liveAccountSession,requestAccountAction} from './member-account-actions.mjs';
import {db,one,run} from './db.mjs';
import {safeEqual} from './core.mjs';
import {validMemberPassword,checkMemberPassword,hashMemberPassword,limitMemberAuth} from './member-credentials.mjs';

// Account actions always take identity from the live session, never from form IDs.
export async function submitMemberAccount(context,form){
 try{return await handleMemberAccount(context,form);}catch(error){const result=passwordFailure(error)||databaseFailure(error);if(result)return result;throw error;}
}
async function handleMemberAccount({request,url,locals},form){
 const member=locals.member;
 if(request.headers.get('origin')!==url.origin||!member||!safeEqual(String(form.get('csrf')||''),member.csrf))return {status:403,error:'Oturum doğrulanamadı. Sayfayı yenileyip tekrar dene.'};
 if(!liveAccountSession(member))return {status:403,error:'Hesabına erişilemiyor.'};
 const action=String(form.get('action')||'');
 if(action.startsWith('request-'))return writeDatabase(()=>requestAccountAction({request,url,locals},form,{transaction:false}),{signal:request.signal});
 if(action==='cancel-actions')return writeDatabase(()=>{
  if(!liveAccountSession(member))return {status:403,error:'Oturumun sonlandırıldı. Yeniden giriş yap.'};
  run('DELETE FROM member_account_actions WHERE member_id=?',member.member_id);
  return {status:303,saved:'iptal'};
 },{signal:request.signal});
 if(action==='avatar'){
  const key=String(form.get('avatar')??'');
  if(!avatarPreset(key))return {status:400,error:'Listeden geçerli bir avatar seç.'};
  return retryDatabaseWrite(()=>withMemberWrite(member.member_id,form.get('version'),'member:'+member.member_id,'avatar',()=>{
   if(!liveAccountSession(member))return {status:403,error:'Oturumun sonlandırıldı. Yeniden giriş yap.'};
   run('INSERT INTO member_avatar_presets(member_id,preset_key) VALUES(?,?) ON CONFLICT(member_id) DO UPDATE SET preset_key=excluded.preset_key',member.member_id,key);
   return {status:303,saved:'avatar'};
  }),{signal:request.signal});
 }
 if(action==='profile'){
  const name=String(form.get('display_name')||'').trim().normalize('NFC');
  if(name.length<2||name.length>60||/[\u0000-\u001f\u007f]/.test(name))return {status:400,error:'Görünen adın 2 ile 60 karakter arasında olmalı.'};
  return retryDatabaseWrite(()=>withMemberWrite(member.member_id,form.get('version'),'member:'+member.member_id,'profile',()=>{
   if(!liveAccountSession(member))return {status:403,error:'Oturumun sonlandırıldı. Yeniden giriş yap.'};
   run('UPDATE members SET display_name=? WHERE id=?',name,member.member_id);return {status:303,saved:'profil'};
  }),{signal:request.signal});
 }
 if(action==='revoke-others'){
  return writeDatabase(()=>{
   if(!liveAccountSession(member))return {status:403,error:'Oturumun sonlandırıldı. Yeniden giriş yap.'};
   run('DELETE FROM member_sessions WHERE member_id=? AND token_hash<>?',member.member_id,member.token_hash);
   return {status:303,saved:'oturumlar'};
  },{signal:request.signal});
 }
 if(action==='password'){
  const passwordOptions={signal:request.signal,deadline:Date.now()+3000};
  checkPasswordRequest(request.signal);
  if(!await writeDatabase(()=>limitMemberAuth('password:'+member.member_id,5),passwordOptions))return {status:429,error:'Çok fazla deneme. 15 dakika sonra tekrar dene.'};
  const credential=one('SELECT * FROM member_credentials WHERE member_id=?',member.member_id);
  if(!credential||credential.verified_email!==String(member.email).toLowerCase())return {status:400,error:'İlk parolanı belirlemek için “Parolamı unuttum” bağlantısını kullan.'};
  if(!await checkMemberPassword(String(form.get('current_password')||''),credential.password_hash,passwordOptions))return {status:400,error:'Mevcut parolan doğru değil.'};
  const password=String(form.get('password')||'');
  if(!validMemberPassword(password))return {status:400,error:'Yeni parolan 12 ile 128 karakter arasında olmalı.'};
  const hash=await hashMemberPassword(password,passwordOptions);
  checkPasswordRequest(request.signal,passwordOptions.deadline);
  const result=await retryDatabaseWrite(()=>{
  db.exec('BEGIN IMMEDIATE');
  try{
   checkPasswordRequest(request.signal,passwordOptions.deadline);
   if(!liveAccountSession(member)){db.exec('ROLLBACK');return {status:403,error:'Oturumun sonlandırıldı. Yeniden giriş yap.'};}
   const conflict=checkMemberVersion(member.member_id,form.get('version'));
   if(conflict){db.exec('ROLLBACK');return conflict;}
   identityActor('member:'+member.member_id,'password-change');
   const changed=run('UPDATE member_credentials SET password_hash=? WHERE member_id=? AND password_hash=? AND verified_email=?',hash,member.member_id,credential.password_hash,String(member.email).toLowerCase());
   if(!changed.changes){db.exec('ROLLBACK');return {status:409,error:'Hesabın başka bir işlemde değişti. Sayfayı yenileyip tekrar dene.'};}
   run('DELETE FROM member_auth_tokens WHERE member_id=?',member.member_id);
   run('DELETE FROM member_account_actions WHERE member_id=?',member.member_id);
   run('DELETE FROM member_sessions WHERE member_id=? AND token_hash<>?',member.member_id,member.token_hash);
   clearIdentityActor();db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
  },passwordOptions);if(result)return result;
  return {status:303,saved:'parola'};
 }
 return {status:400,error:'Geçersiz işlem.'};
}

export function memberAccount(member,now=Math.floor(Date.now()/1000)){
 return {
  google:!!one('SELECT member_id FROM google_accounts WHERE member_id=?',member.member_id),
  password:!!one('SELECT member_id FROM member_credentials WHERE member_id=? AND verified_email=?',member.member_id,String(member.email).toLowerCase()),
  sessions:Number(one('SELECT COUNT(*) n FROM member_sessions WHERE member_id=? AND (expires_at=0 OR expires_at>?)',member.member_id,now).n)
 };
}
