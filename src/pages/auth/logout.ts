import {writeDatabase} from '../../lib/db-write.mjs';
import {run} from '../../lib/db.mjs';
import {safeEqual,digest} from '../../lib/core.mjs';
export const POST=async({request,url,locals,cookies,redirect})=>{
 if(request.headers.get('origin')!==url.origin)return new Response('Geçersiz istek',{status:403});
 const form=await request.formData(),member=locals.member;
 if(!member||!safeEqual(String(form.get('csrf')||''),member.csrf))return new Response('Oturum doğrulanamadı',{status:403});
 await writeDatabase(()=>{
  const rawAdmin=cookies.get?.('arena_admin')?.value;if(rawAdmin)run('DELETE FROM sessions WHERE token_hash=?',digest(rawAdmin));
  run('DELETE FROM member_sessions WHERE token_hash=?',member.token_hash);
 },{signal:request.signal});
 cookies.delete('arena_admin',{path:'/'});cookies.delete('arena_member',{path:'/'});return redirect('/giris',303);
};
