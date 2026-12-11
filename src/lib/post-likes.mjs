import {randomBytes,createHash} from 'node:crypto';
import {one,run} from './db.mjs';
const hash=value=>createHash('sha256').update(value).digest('hex');
export const LIKE_COOKIE='arena_like_visitor';
export const likeVisitorHash=cookies=>{const raw=cookies.get(LIKE_COOKIE)?.value;return /^[a-f0-9]{64}$/.test(raw||'')?hash(raw):null;};
export function likeVisitor(cookies,url){
 let raw=cookies.get(LIKE_COOKIE)?.value;
 if(!/^[a-f0-9]{64}$/.test(raw||'')||one('SELECT 1 FROM post_like_claims WHERE visitor_hash=?',hash(raw))){
  raw=randomBytes(32).toString('hex');
  cookies.set(LIKE_COOKIE,raw,{path:'/',httpOnly:true,secure:url.protocol==='https:',sameSite:'lax',maxAge:400*86400});
 }
 return {actor:'visitor:'+hash(raw),csrf:hash('post-like-csrf:'+raw)};
}
export function guestLikeIdentity(cookies){
 const raw=cookies.get(LIKE_COOKIE)?.value,visitor=likeVisitorHash(cookies);
 if(!visitor||one('SELECT 1 FROM post_like_claims WHERE visitor_hash=?',visitor))return null;
 return {actor:'visitor:'+visitor,csrf:hash('post-like-csrf:'+raw)};
}
// Caller owns the login transaction: session issuance and ALL guest likes move
// together. A tombstone prevents an in-flight guest request reclaiming the cookie.
export function mergeGuestLikes(visitorHash,memberId,now=Math.floor(Date.now()/1000)){
 if(!visitorHash||one('SELECT 1 FROM post_like_claims WHERE visitor_hash=?',visitorHash))return;
 run('INSERT INTO post_likes(post_id,actor,member_id,created_at) SELECT post_id,?,?,created_at FROM post_likes WHERE actor=? ON CONFLICT(post_id,actor) DO NOTHING','member:'+memberId,memberId,'visitor:'+visitorHash);
 run('DELETE FROM post_likes WHERE actor=?','visitor:'+visitorHash);
 run('INSERT INTO post_like_claims VALUES(?,?)',visitorHash,now);
}
export function likeState(postId,actor){
 return one("SELECT (SELECT COUNT(*) FROM post_likes WHERE post_id=p.id) count,EXISTS(SELECT 1 FROM post_likes WHERE post_id=p.id AND actor=?) liked FROM posts p WHERE p.id=? AND p.status='published'",actor,postId);
}
// Called inside writeDatabase. Desired-state writes are idempotent, never toggle.
export function setPostLike(postId,actor,memberId,liked,ip,now=Math.floor(Date.now()/1000)){
 if(!likeState(postId,actor))return {error:'Yazı bulunamadı.',status:404};
 if(actor.startsWith('visitor:')&&one('SELECT 1 FROM post_like_claims WHERE visitor_hash=?',actor.slice(8)))return {error:'Oturum değişti. Sayfayı yenile.',status:409};
 const limits=[['actor:'+actor,60],['ip:'+ip,120],['global',1200]];
 for(const [key,max] of limits){const row=one('SELECT count FROM post_like_limits WHERE key=? AND window_start>?',hash(String(key)),now-60);if(row&&row.count>=max)return {error:'Çok fazla istek gönderildi. Bir dakika sonra tekrar dene.',status:429};}
 run('DELETE FROM post_like_limits WHERE window_start<=?',now-120);
 for(const [key] of limits)run('INSERT INTO post_like_limits VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN window_start>? THEN count+1 ELSE 1 END,window_start=CASE WHEN window_start>? THEN window_start ELSE excluded.window_start END',hash(String(key)),now,now-60,now-60);
 if(liked)run('INSERT INTO post_likes VALUES(?,?,?,?) ON CONFLICT(post_id,actor) DO NOTHING',postId,actor,memberId,now);
 else run('DELETE FROM post_likes WHERE post_id=? AND actor=?',postId,actor);
 return likeState(postId,actor);
}
