import {likeVisitorHash,LIKE_COOKIE} from '../../../lib/post-likes.mjs';
import {databaseFailure} from '../../../lib/database-admission.mjs';
import {one} from '../../../lib/db.mjs';
import {digest} from '../../../lib/core.mjs';
import {writeDatabase} from '../../../lib/db-write.mjs';
import {googleFlowCookie,safeReturn,consumeGoogleState,verifyGoogleCode,memberForGoogle,createMemberSession,grantAdminSession,googleConfigured,cookieOptions,memberCookieOptions} from '../../../lib/member-auth.mjs';
import {beginGoogleSignup} from '../../../lib/member-credentials.mjs';
export const GET=async({url,cookies,redirect,request})=>{
 const key=url.searchParams.get('state');
 const name=key&&/^[a-f0-9]{64}$/.test(key)?googleFlowCookie(key):null;
 // Accept a flow started immediately before the release for its remaining lifetime.
 const cookie=name&&cookies.get(name)?.value?name:'arena_oauth';
 const browser=name&&cookies.get(cookie)?.value;
 const state=browser&&/^[a-f0-9]{64}$/.test(browser)?await writeDatabase(()=>consumeGoogleState(key,browser),{signal:request.signal}):null;
 if(state)cookies.delete(cookie,{...cookieOptions});
 const next=safeReturn(state?.return_to);
 const fail=(error:string)=>redirect((state?.adminFlowRequested?'/admin/dogrula':'/giris')+'?hata='+error+(next!=='/'?'&sonraki='+encodeURIComponent(next):''),303);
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
  const visitorHash=likeVisitorHash(cookies);
  const result=await writeDatabase(()=>{
   const member=memberForGoogle(payload);
   if(!member)return {signup:beginGoogleSignup(payload,next)};
   return {session:createMemberSession(member.id,undefined,{adminVerified:true,visitorHash})};
  },{signal:request.signal});
  if(!result.session){
   if(!result.signup)return fail('uye');
   cookies.set('arena_google_signup',result.signup,{...cookieOptions,maxAge:600});
   return redirect('/kayit?google=1&sonraki='+encodeURIComponent(next),303);
  }
  cookies.set('arena_member',result.session,memberCookieOptions);
  cookies.delete(LIKE_COOKIE,{path:'/'});
  cookies.delete('arena_google_signup',{path:'/'});
  return redirect(next,303);
 }catch(error){if(databaseFailure(error))throw error;return fail('dogrulama');}
};
