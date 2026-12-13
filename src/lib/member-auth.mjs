import {mergeGuestLikes} from './post-likes.mjs';
import {isStaff} from './roles.mjs';
import {identityActor,clearIdentityActor} from './member-identity.mjs';
import {OAuth2Client} from 'google-auth-library';
import {createHash} from 'node:crypto';
import {db,one,all,run} from './db.mjs';
import {token,digest,safeEqual,SITE} from './core.mjs';

// Some legacy redirects omit sa; code/error still denotes a callback.
// The callback handler independently validates browser state, PKCE and nonce.
export function legacyGooglePath(url){
 if(url.pathname!=='/index.php')return null;
 const params=new URLSearchParams(url.search.slice(1).replace(/;/g,'&'));
 if(params.get('action')!=='googleoauth')return null;
 const callback=params.get('sa')==='callback'||params.has('code')||params.has('error');
 return (callback?'/auth/google/callback':'/auth/google')+'?'+params;
}
export const googleConfigured=()=>!!(process.env.GOOGLE_OAUTH_CLIENT_ID&&process.env.GOOGLE_OAUTH_CLIENT_SECRET);
// Preserve the authorized legacy callback through the Astro compatibility route.
export const googleCallback=()=> 'https://arenaturka.com/index.php?action=googleoauth;sa=callback';
export const googleLoginHref=()=>'/auth/google';
export const cookieOptions={path:'/',httpOnly:true,secure:true,sameSite:'lax'};
// Browsers cap persistent cookies; renew on authenticated requests. The server
// session itself has no deadline (expires_at=0) and can always be revoked.
/** @type {import('astro').AstroCookieSetOptions} */
export const memberCookieOptions={...cookieOptions,maxAge:400*86400};
export function safeReturn(value){
 if(typeof value!=='string'||!value.startsWith('/')||value.startsWith('//')||/[\\\r\n]/.test(value))return '/';
 try{
  const url=new URL(value,SITE);
  // Recheck the serialized path before using it as a relative Location.
  const path=decodeURIComponent(url.pathname);
  if(url.origin!==SITE||/^\/[\/\\]/.test(path)||/^\/(?:auth|giris|kayit|api|admin|index\.php)(?:\/|$)/i.test(path))return '/';
  return url.pathname+url.search+url.hash;
 }catch{return '/';}
}
export function memberLoginHref(url){
 return '/giris?sonraki='+encodeURIComponent(safeReturn(url.pathname+url.search+url.hash));
}
export const googleFlowCookie=state=>'__Host-arena_oauth_'+digest(state).slice(0,32);
export function beginGoogle(returnTo,now=Math.floor(Date.now()/1000)){
 const state=token(),browser=token(),verifier=token(),nonce=token();
 run('DELETE FROM oauth_states WHERE expires_at<=?',now);
 run('INSERT INTO oauth_states VALUES(?,?,?,?,?,?)',digest(state),digest(browser),verifier,nonce,safeReturn(returnTo),now+600);
 const params=new URLSearchParams({client_id:process.env.GOOGLE_OAUTH_CLIENT_ID,redirect_uri:googleCallback(),response_type:'code',scope:'openid email',state,nonce,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256',prompt:'select_account'});
 return {browser,cookie:googleFlowCookie(state),url:'https://accounts.google.com/o/oauth2/v2/auth?'+params};
}
export function consumeGoogleState(state,browser,now=Math.floor(Date.now()/1000)){
 if(typeof state!=='string'||typeof browser!=='string'||state.length!==64||browser.length!==64)return null;
 const row=one('SELECT * FROM oauth_states WHERE state_hash=?',digest(state));
 if(!row||row.expires_at<=now||!safeEqual(row.browser_hash,digest(browser)))return null;
 const adminFlow=one('SELECT session_hash,identity_version,created_at FROM admin_oauth_flows WHERE state_hash=?',digest(state));
 const deleted=run('DELETE FROM oauth_states WHERE state_hash=?',digest(state));
 return deleted.changes===1?{...row,adminFlow,adminFlowRequested:row.return_to==='/admin/dogrula'}:null;
}
// getToken returns credentials without storing them on the client. Reuse
// Google's expiring signing certificate cache, never set user credentials.
let googleClient;
export async function verifyGoogleCode(code,state){
 const client=googleClient??=new OAuth2Client({
  clientId:process.env.GOOGLE_OAUTH_CLIENT_ID,clientSecret:process.env.GOOGLE_OAUTH_CLIENT_SECRET,
  redirectUri:googleCallback(),transporterOptions:{timeout:10000}
 });
 const {tokens}=await client.getToken({code,codeVerifier:state.verifier,redirect_uri:googleCallback()});
 const ticket=await client.verifyIdToken({idToken:tokens.id_token||'',audience:process.env.GOOGLE_OAUTH_CLIENT_ID});
 const payload=ticket.getPayload();
 if(!payload||!safeEqual(payload.nonce||'',state.nonce)||payload.email_verified!==true||!payload.sub||!payload.email)throw new Error('Invalid Google identity');
 return payload;
}
export function memberForGoogle(payload,now=Math.floor(Date.now()/1000)){
 if(payload.email_verified!==true||typeof payload.sub!=='string'||!payload.sub||typeof payload.email!=='string')return null;
 const linked=one('SELECT m.id,m.display_name,m.email,m.source_active FROM google_accounts g JOIN members m ON m.id=g.member_id WHERE g.subject=?',payload.sub);
 if(linked)return linked.source_active===1?linked:null;
 // For first-time linking Google must be authoritative for the address.
 // Previously linked external-address Google accounts retain their source subject.
 if(!payload.email.toLowerCase().endsWith('@gmail.com')&&!payload.hd)return null;
 const ownsTransaction=!db.isTransaction;
 if(ownsTransaction)db.exec('BEGIN IMMEDIATE');
 try{
  const matches=all('SELECT id,display_name,email,source_active FROM members WHERE lower(email)=lower(?)',payload.email);
  const member=matches.length===1&&matches[0].source_active===1?matches[0]:null;
  if(!member||one('SELECT subject FROM google_accounts WHERE member_id=?',member.id)){if(ownsTransaction)db.exec('ROLLBACK');return null;}
  identityActor('member:'+member.id,'google-link');
  run('INSERT INTO google_accounts VALUES(?,?,?)',payload.sub,member.id,now);clearIdentityActor();if(ownsTransaction)db.exec('COMMIT');return member;
 }catch(error){if(ownsTransaction)db.exec('ROLLBACK');throw error;}
}
export function createMemberSession(memberId,now=Math.floor(Date.now()/1000),{adminVerified=false,visitorHash=null}={}){
 mergeGuestLikes(visitorHash,memberId,now);
 const raw=token();run('DELETE FROM member_sessions WHERE expires_at<>0 AND expires_at<=?',now);
 run('INSERT INTO member_sessions VALUES(?,?,?,?)',digest(raw),memberId,token(),0);if(adminVerified)grantAdminSession(digest(raw),now);return raw;
}
/** @returns {import('./session-types').MemberSession | null | undefined} */
export function readMemberSession(raw,now=Math.floor(Date.now()/1000),{upgrade=true}={}){
 if(typeof raw!=='string'||raw.length!==64)return null;
 const member=one('SELECT s.*,m.display_name,m.email,m.login,m.role,m.source_active,(SELECT version FROM member_identity_versions WHERE member_id=m.id AND deleted=0) identity_version FROM member_sessions s JOIN members m ON m.id=s.member_id WHERE s.token_hash=? AND (s.expires_at=0 OR s.expires_at>?) AND m.source_active=1',digest(raw),now);
 // Upgrade an existing, still-valid session without reviving expired sessions.
 if(upgrade&&member&&member.expires_at!==0){run('UPDATE member_sessions SET expires_at=0 WHERE token_hash=?',member.token_hash);member.expires_at=0;}
 return member;
}

// A role is read from the database on every request, so revocation is immediate.
/**
 * @param {import('./session-types').MemberSession | null | undefined} member
 * @returns {import('./session-types').MemberAdminSession | null}
 */
export function memberAdminSession(member,now=Math.floor(Date.now()/1000)){
 if(!isStaff(member?.role)||member.source_active!==1||!one(`SELECT 1 FROM admin_elevations e JOIN member_sessions s ON s.token_hash=e.session_hash JOIN members m ON m.id=s.member_id JOIN member_identity_versions v ON v.member_id=m.id AND v.deleted=0 WHERE e.session_hash=? AND e.expires_at>? AND e.identity_version=v.version AND m.role IN ('admin','editor','writer') AND m.source_active=1 AND (s.expires_at=0 OR s.expires_at>?)`,member.token_hash,now,now))return null;
 return {auth_kind:'member',role:member.role,member_id:member.member_id,username:member.login,token_hash:member.token_hash,csrf:member.csrf,expires_at:member.expires_at};
}

export const ADMIN_ELEVATION_SECONDS=12*3600;
export function grantAdminSession(sessionHash,now=Math.floor(Date.now()/1000),expectedVersion=null){
 const current=one(`SELECT v.version FROM member_sessions s JOIN members m ON m.id=s.member_id JOIN member_identity_versions v ON v.member_id=m.id AND v.deleted=0 WHERE s.token_hash=? AND m.role IN ('admin','editor','writer') AND m.source_active=1 AND (s.expires_at=0 OR s.expires_at>?)`,sessionHash,now);
 if(!current||(expectedVersion!==null&&current.version!==expectedVersion))return false;
 run('INSERT INTO admin_elevations VALUES(?,?,?,?) ON CONFLICT(session_hash) DO UPDATE SET identity_version=excluded.identity_version,verified_at=excluded.verified_at,expires_at=excluded.expires_at',sessionHash,current.version,now,now+ADMIN_ELEVATION_SECONDS);return true;
}
export function beginAdminGoogle(member,now=Math.floor(Date.now()/1000)){
 const flow=beginGoogle('/',now),url=new URL(flow.url),state=url.searchParams.get('state');
 run('INSERT INTO admin_oauth_flows VALUES(?,?,?,?)',digest(state),member.token_hash,member.identity_version,now);
 // This reserved return marker survives session/identity revocation cascades.
 // Public OAuth return validation never accepts /admin paths.
 run('UPDATE oauth_states SET return_to=? WHERE state_hash=?','/admin/dogrula',digest(state));
 url.searchParams.set('max_age','0');flow.url=url.href;return flow;
}
