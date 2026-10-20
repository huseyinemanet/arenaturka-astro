import {consumeGoogleState,verifyGoogleCode,memberForGoogle,createMemberSession,googleConfigured,cookieOptions,memberCookieOptions} from '../../../lib/member-auth.mjs';
import {beginGoogleSignup} from '../../../lib/member-credentials.mjs';
export const GET=async({url,cookies,redirect})=>{
 const browser=cookies.get('arena_oauth')?.value;
 cookies.delete('arena_oauth',{path:'/'});
 const state=consumeGoogleState(url.searchParams.get('state'),browser);
 const fail=(error:string)=>redirect('/giris?hata='+error+(state&&state.return_to!=='/'?'&sonraki='+encodeURIComponent(String(state.return_to)):''),303);
 if(!state||url.searchParams.has('error'))return fail('dogrulama');
 if(!googleConfigured())return fail('yapilandirma');
 try{
  const code=url.searchParams.get('code');if(!code||code.length>4096)return fail('dogrulama');
  const payload=await verifyGoogleCode(code,state),member=memberForGoogle(payload);
  if(!member){
   const signup=beginGoogleSignup(payload,state.return_to);
   if(signup){cookies.set('arena_google_signup',signup,{...cookieOptions,maxAge:600});return redirect('/kayit?google=1',303);}
   return redirect('/giris?hata=uye&sonraki='+encodeURIComponent(String(state.return_to)),303);
  }
  cookies.set('arena_member',createMemberSession(member.id),memberCookieOptions);
  cookies.delete('arena_google_signup',{path:'/'});
  return redirect(state.return_to,303);
 }catch{return fail('dogrulama');}
};
