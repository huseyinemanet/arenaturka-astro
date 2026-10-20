import {withAdminResult} from '../../lib/admin-result';
import {recordError} from '../../lib/error-log.mjs';
import {one,run} from '../../lib/db.mjs';
import {checkPassword,token,digest} from '../../lib/core.mjs';
import type {APIContext} from 'astro';
export const POST=async(context:APIContext)=>withAdminResult(context,async()=>{
 const {request,locals,redirect,cookies}=context;
  const now=Math.floor(Date.now()/1000),ip=request.headers.get('x-real-ip')||'local';
  const rate=one<{ip:string,attempts:number,window_start:number}>('SELECT * FROM login_attempts WHERE ip=?',ip);
  if(rate&&rate.window_start>now-900&&rate.attempts>=8) return new Response('Çok fazla deneme. 15 dakika sonra tekrar deneyin.',{status:429});
  const data=await request.formData(),username=String(data.get('username')||'').slice(0,80),password=String(data.get('password')||'').slice(0,512);
  const admin=one('SELECT * FROM admins WHERE username=?',username);
  // Keep the password computation on both success and failure paths.
  const valid=checkPassword(password,admin?.password_hash||'00000000000000000000000000000000:'+('0'.repeat(128)));
  if(!admin||!valid){
    recordError({request,status:401,message:'Yönetici girişi başarısız.',ip});
    run('INSERT INTO login_attempts(ip,attempts,window_start) VALUES(?,1,?) ON CONFLICT(ip) DO UPDATE SET attempts=CASE WHEN window_start<? THEN 1 ELSE attempts+1 END,window_start=CASE WHEN window_start<? THEN ? ELSE window_start END',ip,now,now-900,now-900,now);
    return request.headers.get('accept')?.includes('application/json')?Response.json({error:'Kullanıcı adı veya parola yanlış.'},{status:401}):redirect('/admin/giris?hata=1',303);
  }
  const sid=token();run('DELETE FROM sessions WHERE expires_at<?',now);
  run('INSERT INTO sessions VALUES(?,?,?,?)',digest(sid),admin.id,token(),now+43200);
  run('DELETE FROM login_attempts WHERE ip=?',ip);
  cookies.set('arena_admin',sid,{path:'/',httpOnly:true,secure:new URL(request.url).protocol==='https:',sameSite:'lax',maxAge:43200});
  return request.headers.get('accept')?.includes('application/json')?Response.json({ok:true,message:'Yönetici girişi yapıldı.',location:'/admin'}):redirect('/admin',303);
});
