import {likeVisitorHash,LIKE_COOKIE} from '../../../lib/post-likes.mjs';
import {databaseFailure,retryDatabaseWrite} from '../../../lib/database-admission.mjs';
import {one} from '../../../lib/db.mjs';
import {digest} from '../../../lib/core.mjs';
import {writeDatabase} from '../../../lib/db-write.mjs';
import {consumeGoogleState,verifyGoogleCode,memberForGoogle,createMemberSession,grantAdminSession,googleConfigured,cookieOptions,memberCookieOptions} from '../../../lib/member-auth.mjs';
import {beginGoogleSignup} from '../../../lib/member-credentials.mjs';
export const GET=async({url,cookies,redirect,request})=>{
 const browser=cookies.get('arena_oauth')?.value;
 cookies.delete('arena_oauth',{path:'/'});
 const state=await writeDatabase(()=>consumeGoogleState(url.searchParams.get('state'),browser),{signal:request.signal});
 const fail=(error:string)=>redirect((state?.adminFlowRequested?'/admin/dogrula':'/giris')+'?hata='+error+(state&&state.return_to!=='/'?'&sonraki='+encodeURIComponent(String(state.return_to)):''),303);
 if(!state||url.searchParams.has('error')||(state.adminFlowRequested&&!state.adminFlow))return fail('dogrulama');
 if(!googleConfigured())return fail('yapilandirma');
 try{
  const code=url.searchParams.get('code');if(!code||code.length>4096)return fail('dogrulama');
  const payload=await verifyGoogleCode(code,state);
  if(state.adminFlow){
   const flow=state.adminFlow,raw=cookies.get('arena_member')?.value;
   if(!raw||digest(raw)!==flow.session_hash||!Number.isFinite(Number(payload.iat))||Number(payload.iat)<flow.created_at-60)return fail('dogrulama');
   const granted=await writeDatabase(()=>{
    const linked=one('SELECT g.subject FROM google_accounts g JOIN member_sessions s ON s.member_id=g.member_id WHERE s.token_hash=?',flow.session_hash);
    return linked?.subject===payload.sub&&grantAdminSession(flow.session_hash,undefined,flow.identity_version);
   },{signal:request.signal});
   return granted?redirect('/admin',303):fail('dogrulama');
  }
  const member=await retryDatabaseWrite(()=>memberForGoogle(payload),{signal:request.signal});
  if(!member){
   const signup=await writeDatabase(()=>beginGoogleSignup(payload,state.return_to),{signal:request.signal});
   if(signup){cookies.set('arena_google_signup',signup,{...cookieOptions,maxAge:600});return redirect('/kayit?google=1',303);}
   return redirect('/giris?hata=uye&sonraki='+encodeURIComponent(String(state.return_to)),303);
  }
  cookies.set('arena_member',await writeDatabase(()=>createMemberSession(member.id,undefined,{adminVerified:true,visitorHash:likeVisitorHash(cookies)}),{signal:request.signal}),memberCookieOptions);
  cookies.delete(LIKE_COOKIE,{path:'/'});
  cookies.delete('arena_google_signup',{path:'/'});
  return redirect(state.return_to,303);
 }catch(error){if(databaseFailure(error))throw error;return fail('dogrulama');}
};
