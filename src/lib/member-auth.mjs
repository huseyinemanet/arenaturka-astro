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
 try{const url=new URL(value,SITE);return url.origin===SITE&&!/^\/(?:auth|giris|api|admin)(?:\/|$)/.test(url.pathname)?url.pathname+url.search+url.hash:'/';}catch{return '/';}
}
export function memberLoginHref(url){
 return '/giris?sonraki='+encodeURIComponent(safeReturn(url.pathname+url.search+url.hash));
}
export function beginGoogle(returnTo,now=Math.floor(Date.now()/1000)){
 const state=token(),browser=token(),verifier=token(),nonce=token();
 run('DELETE FROM oauth_states WHERE expires_at<=?',now);
 run('INSERT INTO oauth_states VALUES(?,?,?,?,?,?)',digest(state),digest(browser),verifier,nonce,safeReturn(returnTo),now+600);
 const params=new URLSearchParams({client_id:process.env.GOOGLE_OAUTH_CLIENT_ID,redirect_uri:googleCallback(),response_type:'code',scope:'openid email',state,nonce,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256',prompt:'select_account'});
 return {browser,url:'https://accounts.google.com/o/oauth2/v2/auth?'+params};
}
export function consumeGoogleState(state,browser,now=Math.floor(Date.now()/1000)){
 if(typeof state!=='string'||typeof browser!=='string'||state.length!==64||browser.length!==64)return null;
 const row=one('SELECT * FROM oauth_states WHERE state_hash=?',digest(state));
 if(!row||row.expires_at<=now||!safeEqual(row.browser_hash,digest(browser)))return null;
 const deleted=run('DELETE FROM oauth_states WHERE state_hash=?',digest(state));
 return deleted.changes===1?row:null;
}
export async function verifyGoogleCode(code,state){
 const client=new OAuth2Client(process.env.GOOGLE_OAUTH_CLIENT_ID,process.env.GOOGLE_OAUTH_CLIENT_SECRET,googleCallback());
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
 db.exec('BEGIN IMMEDIATE');
 try{
  const matches=all('SELECT id,display_name,email,source_active FROM members WHERE lower(email)=lower(?)',payload.email);
  const member=matches.length===1&&matches[0].source_active===1?matches[0]:null;
  if(!member||one('SELECT subject FROM google_accounts WHERE member_id=?',member.id)){db.exec('ROLLBACK');return null;}
  identityActor('member:'+member.id,'google-link');
  run('INSERT INTO google_accounts VALUES(?,?,?)',payload.sub,member.id,now);clearIdentityActor();db.exec('COMMIT');return member;
 }catch(error){db.exec('ROLLBACK');throw error;}
}
export function createMemberSession(memberId,now=Math.floor(Date.now()/1000)){
 const raw=token();run('DELETE FROM member_sessions WHERE expires_at<>0 AND expires_at<=?',now);
 run('INSERT INTO member_sessions VALUES(?,?,?,?)',digest(raw),memberId,token(),0);return raw;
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
export function memberAdminSession(member){
 if(member?.role!=='admin'||member.source_active!==1)return null;
 return {auth_kind:'member',member_id:member.member_id,username:member.login,token_hash:member.token_hash,csrf:member.csrf,expires_at:member.expires_at};
}
