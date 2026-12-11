import {isStaff} from '../../../lib/roles.mjs';
import {writeDatabase} from '../../../lib/db-write.mjs';
import {beginGoogle,beginAdminGoogle,googleConfigured,googleLoginHref,cookieOptions} from '../../../lib/member-auth.mjs';
import {limitMemberAuth} from '../../../lib/member-credentials.mjs';
export const GET=async({url,cookies,redirect,request,locals})=>{
 if(googleLoginHref().startsWith('https://'))return redirect(googleLoginHref(),302);
 if(!googleConfigured())return redirect('/giris?hata=yapilandirma',303);
 if(!await writeDatabase(()=>limitMemberAuth('oauth:'+(request.headers.get('x-real-ip')||'local'),20),{signal:request.signal}))return new Response('Çok fazla deneme. 15 dakika sonra tekrar dene.',{status:429});
 const elevate=url.searchParams.get('admin')==='1';
 if(elevate&&!isStaff(locals.member?.role))return redirect('/giris',303);
 const flow=await writeDatabase(()=>elevate?beginAdminGoogle(locals.member):beginGoogle(url.searchParams.get('sonraki')),{signal:request.signal});
 cookies.set('arena_oauth',flow.browser,{...cookieOptions,maxAge:600});
 return redirect(flow.url,302);
};
