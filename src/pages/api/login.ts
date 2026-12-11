import {databaseFailure,retryDatabaseWrite} from '../../lib/database-admission.mjs';
import {withAdminResult} from '../../lib/admin-result';
import {recordError} from '../../lib/error-log.mjs';
import {db,one,run} from '../../lib/db.mjs';
import {checkPassword,token,digest} from '../../lib/core.mjs';
import {passwordFailure,checkPasswordRequest} from '../../lib/password-pool.mjs';
import type {APIContext} from 'astro';
// Reserve before expensive work and without an await between read and increment.
function reserveAttempt(ip:string,now:number){
 db.exec('BEGIN IMMEDIATE');
 try{
  const row=one<{attempts:number,window_start:number}>('SELECT * FROM login_attempts WHERE ip=?',ip);
  if(row&&row.window_start>now-900&&row.attempts>=8){db.exec('ROLLBACK');return false;}
  run('INSERT INTO login_attempts VALUES(?,1,?) ON CONFLICT(ip) DO UPDATE SET attempts=CASE WHEN window_start<=? THEN 1 ELSE attempts+1 END,window_start=CASE WHEN window_start<=? THEN ? ELSE window_start END',ip,now,now-900,now-900,now);
  db.exec('COMMIT');return true;
 }catch(error){db.exec('ROLLBACK');throw error;}
}
export const POST=async(context:APIContext)=>withAdminResult(context,async()=>{
 const {request,redirect,cookies}=context,now=Math.floor(Date.now()/1000),ip=request.headers.get('x-real-ip')||'local';
 let data:FormData;try{data=await request.formData();}catch{return new Response('Form okunamadı.',{status:400});}
 const options={signal:request.signal,deadline:Date.now()+3000};
 try{
 if(!await retryDatabaseWrite(()=>reserveAttempt(ip,now),options))return new Response('Çok fazla deneme. 15 dakika sonra tekrar deneyin.',{status:429});
 const username=String(data.get('username')||'').slice(0,80),password=String(data.get('password')||'').slice(0,512);
 const admin=one<{id:number,password_hash:string}>('SELECT * FROM admins WHERE username=?',username);
  const valid=await checkPassword(password,admin?.password_hash,options);
  checkPasswordRequest(request.signal,options.deadline);
  if(!admin||!valid){
   recordError({request,status:401,message:'Yönetici girişi başarısız.',ip});
   return request.headers.get('accept')?.includes('application/json')?Response.json({error:'Kullanıcı adı veya parola yanlış.'},{status:401}):redirect('/admin/giris?hata=1',303);
  }
  let sid=token();const reauth=String(data.get('reauth_session')||'');const result=await retryDatabaseWrite(()=>{db.exec('BEGIN IMMEDIATE');
  try{
   checkPasswordRequest(request.signal,options.deadline);
   // Credentials can change while the isolated computation is running.
   if(!one('SELECT id FROM admins WHERE id=? AND username=? AND password_hash=?',admin.id,username,admin.password_hash)){db.exec('ROLLBACK');return new Response('Giriş bilgileri değişti. Yeniden dene.',{status:401});}
   run('DELETE FROM sessions WHERE expires_at<?',now);
   if(reauth){
    const raw=cookies.get('arena_admin')?.value;
    if(!raw||!one('SELECT 1 FROM sessions WHERE token_hash=? AND admin_id=? AND csrf=? AND expires_at>?',digest(raw),admin.id,reauth,now)){db.exec('ROLLBACK');return new Response('Oturum değişti. Yeniden giriş yap.',{status:401});}
    // A fresh password check keeps the session-bound CSRF of an open editor.
    sid=raw;run('UPDATE sessions SET expires_at=? WHERE token_hash=?',now+43200,digest(sid));
   }else run('INSERT INTO sessions VALUES(?,?,?,?)',digest(sid),admin.id,token(),now+43200);
   run('DELETE FROM login_attempts WHERE ip=?',ip);db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
  },options);if(result)return result;
  cookies.set('arena_admin',sid,{path:'/',httpOnly:true,secure:new URL(request.url).protocol==='https:',sameSite:'lax',maxAge:43200});
  return request.headers.get('accept')?.includes('application/json')?Response.json({ok:true,message:'Yönetici girişi yapıldı.',location:'/admin'}):redirect('/admin',303);
 }catch(error){
  const result=passwordFailure(error)||databaseFailure(error);if(!result)throw error;
  return new Response(result.error,{status:result.status,headers:result.status===503?{'Retry-After':'1'}:{}});
 }
});
