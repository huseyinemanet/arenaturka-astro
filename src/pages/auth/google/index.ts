import {isStaff} from '../../../lib/roles.mjs';
import {writeDatabase} from '../../../lib/db-write.mjs';
import {beginGoogle,beginAdminGoogle,googleConfigured,cookieOptions} from '../../../lib/member-auth.mjs';
import {limitMemberAuth} from '../../../lib/member-credentials.mjs';
export const GET=async({url,cookies,redirect,request,locals})=>{
 if(!googleConfigured())return redirect('/giris?hata=yapilandirma',303);
 const elevate=url.searchParams.get('admin')==='1';
 if(elevate&&!isStaff(locals.member?.role))return redirect('/giris',303);
 const flow=await writeDatabase(()=>{
  if(!limitMemberAuth('oauth:'+(request.headers.get('x-real-ip')||'local'),20))return null;
  return elevate?beginAdminGoogle(locals.member):beginGoogle(url.searchParams.get('sonraki'));
 },{signal:request.signal});
 if(!flow)return new Response('Çok fazla deneme. 15 dakika sonra tekrar dene.',{status:429});
 cookies.set(flow.cookie,flow.browser,{...cookieOptions,maxAge:600});
 return redirect(flow.url,302);
};
