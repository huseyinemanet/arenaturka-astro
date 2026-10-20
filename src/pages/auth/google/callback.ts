import {databaseFailure,retryDatabaseWrite} from '../../../lib/database-admission.mjs';
import {writeDatabase} from '../../../lib/db-write.mjs';
import {consumeGoogleState,verifyGoogleCode,memberForGoogle,createMemberSession,googleConfigured,cookieOptions,memberCookieOptions} from '../../../lib/member-auth.mjs';
import {beginGoogleSignup} from '../../../lib/member-credentials.mjs';
export const GET=async({url,cookies,redirect,request})=>{
 const browser=cookies.get('arena_oauth')?.value;
 cookies.delete('arena_oauth',{path:'/'});
 const state=await writeDatabase(()=>consumeGoogleState(url.searchParams.get('state'),browser),{signal:request.signal});
 const fail=(error:string)=>redirect('/giris?hata='+error+(state&&state.return_to!=='/'?'&sonraki='+encodeURIComponent(String(state.return_to)):''),303);
 if(!state||url.searchParams.has('error'))return fail('dogrulama');
 if(!googleConfigured())return fail('yapilandirma');
 try{
  const code=url.searchParams.get('code');if(!code||code.length>4096)return fail('dogrulama');
  const payload=await verifyGoogleCode(code,state),member=await retryDatabaseWrite(()=>memberForGoogle(payload),{signal:request.signal});
  if(!member){
   const signup=await writeDatabase(()=>beginGoogleSignup(payload,state.return_to),{signal:request.signal});
   if(signup){cookies.set('arena_google_signup',signup,{...cookieOptions,maxAge:600});return redirect('/kayit?google=1',303);}
   return redirect('/giris?hata=uye&sonraki='+encodeURIComponent(String(state.return_to)),303);
  }
  cookies.set('arena_member',await writeDatabase(()=>createMemberSession(member.id),{signal:request.signal}),memberCookieOptions);
  cookies.delete('arena_google_signup',{path:'/'});
  return redirect(state.return_to,303);
 }catch(error){if(databaseFailure(error))throw error;return fail('dogrulama');}
};
