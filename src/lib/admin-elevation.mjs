import {isStaff} from './roles.mjs';
import {one,db} from './db.mjs';
import {safeEqual} from './core.mjs';
import {writeDatabase} from './db-write.mjs';
import {checkMemberPassword,limitMemberAuth} from './member-credentials.mjs';
import {grantAdminSession} from './member-auth.mjs';
import {passwordFailure,checkPasswordRequest} from './password-pool.mjs';
import {databaseFailure,retryDatabaseWrite} from './database-admission.mjs';

export async function verifyAdminPassword(context,form){
 const {request,url,locals}=context,member=locals.member;
 if(request.headers.get('origin')!==url.origin||!member||!isStaff(member.role)||!safeEqual(String(form.get('csrf')||''),member.csrf))return {status:403,error:'Oturum doğrulanamadı.'};
 const options={signal:request.signal,deadline:Date.now()+3000};
 try{
  if(!await writeDatabase(()=>limitMemberAuth('admin-confirm:'+member.member_id,8),options))return {status:429,error:'Çok fazla deneme. 15 dakika sonra tekrar dene.'};
  const credential=one('SELECT c.password_hash FROM member_credentials c JOIN members m ON m.id=c.member_id WHERE c.member_id=? AND c.verified_email=lower(m.email)',member.member_id);
  const password=String(form.get('password')||'');
  const valid=await checkMemberPassword(password,credential?.password_hash,options);
  checkPasswordRequest(request.signal,options.deadline);
  if(!valid||password.length>128||!credential)return {status:401,error:'Parola doğrulanamadı.'};
  return await retryDatabaseWrite(()=>{
   db.exec('BEGIN IMMEDIATE');
   try{
    checkPasswordRequest(request.signal,options.deadline);
    if(!one('SELECT 1 FROM member_credentials WHERE member_id=? AND password_hash=?',member.member_id,credential.password_hash)||!grantAdminSession(member.token_hash,undefined,member.identity_version)){db.exec('ROLLBACK');return {status:401,error:'Hesap bilgileri değişti. Yeniden giriş yap.'};}
    db.exec('COMMIT');return {status:303};
   }catch(error){db.exec('ROLLBACK');throw error;}
  },options);
 }catch(error){const failure=passwordFailure(error)||databaseFailure(error);if(!failure)throw error;return {status:failure.status,error:failure.error};}
}
