import {randomBytes} from 'node:crypto';
import {one,run} from './db.mjs';
import {writeDatabase} from './db-write.mjs';
import {digest,safeEqual} from './core.mjs';

// One long-lived credential for the newsroom automation. It is accepted only as
// a Bearer token on the draft and media-import endpoints plus the read-only tag
// and album lookups (see middleware), so it can neither publish nor reach any
// other admin route, and it can never mint or revoke itself. Only a SHA-256
// digest is stored; the raw value is shown once.
const ROUTES={'/api/newsroom/drafts':['GET','POST'],'/api/newsroom/media':['POST'],'/api/tags':['GET'],'/api/albums':['GET'],'/api/post-game-search':['GET'],'/api/game-import':['GET','POST'],'/api/newsroom/game-profile':['GET','POST']};
export const NEWSROOM_TOKEN_ROUTES=ROUTES;
export const newsroomTokenAllows=(pathname,method)=>Object.hasOwn(ROUTES,pathname)&&ROUTES[pathname].includes(method);
export const NEWSROOM_TOKEN_DAYS=365;
const KEY='newsroom_token';
const FORMAT=/^arn_[0-9a-f]{64}$/;

/** @returns {{hash:string,created_at:number,expires_at:number}|null} */
function stored(){
 try{
  const row=one("SELECT value FROM settings WHERE key=?",KEY);
  const value=row?JSON.parse(row.value):null;
  return value&&/^[0-9a-f]{64}$/.test(value.hash)&&Number.isSafeInteger(value.expires_at)?value:null;
 }catch{return null;}
}

export function newsroomTokenStatus(now=Math.floor(Date.now()/1000)){
 const value=stored();
 return value?{exists:true,created_at:value.created_at,expires_at:value.expires_at,expired:value.expires_at<=now}:{exists:false};
}

/** Replaces any earlier token; returns the raw value exactly once. */
export async function createNewsroomToken(now=Math.floor(Date.now()/1000),days=NEWSROOM_TOKEN_DAYS){
 const raw='arn_'+randomBytes(32).toString('hex');
 const value=JSON.stringify({hash:digest(raw),created_at:now,expires_at:now+days*86400});
 await writeDatabase(()=>{run("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",KEY,value);});
 return {token:raw,expires_at:now+days*86400};
}

export async function revokeNewsroomToken(){
 await writeDatabase(()=>{run('DELETE FROM settings WHERE key=?',KEY);});
}

/** Whether this principal's token is still the current, unexpired credential. */
export function newsroomTokenValid(tokenHash,now=Math.floor(Date.now()/1000)){
 const value=stored();
 return !!value&&value.expires_at>now&&safeEqual(value.hash,tokenHash);
}

/**
 * Principal for a request, or null. Shaped like an admin session so the draft
 * and media endpoints work unchanged; the CSRF value is derived per token.
 * @param {string|null|undefined} authorization
 * @returns {import('./session-types').NewsroomAdminSession|null}
 */
export function newsroomPrincipal(authorization,now=Math.floor(Date.now()/1000)){
 const raw=/^Bearer (\S+)$/.exec(String(authorization||''))?.[1];
 if(!raw||!FORMAT.test(raw))return null;
 const hash=digest(raw);
 if(!newsroomTokenValid(hash,now))return null;
 return {auth_kind:/** @type {'newsroom'} */('newsroom'),token_hash:hash,csrf:digest('newsroom-csrf\0'+hash),expires_at:stored().expires_at,username:'Newsroom'};
}
