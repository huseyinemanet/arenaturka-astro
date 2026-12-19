import {gameReader} from './lib/games/read-client.mjs';
import {admitGame} from './lib/games/capacity.mjs';
import {isStaff,routeAllowed,principalRole,permissionDenied,staffHome} from './lib/roles.mjs';
import {withHtmlCache,clearHtmlCache} from './lib/html-cache-runtime.mjs';
import {enforceHtmlPrivacy} from './lib/html-cache-safety.mjs';
import {withRequestPerformance,measureAsync} from './lib/request-performance.mjs';
import {writingResponse} from './lib/writing-style.mjs';
import {AdminAuthorizationError,adminUnauthorized} from './lib/admin-authorization.mjs';
import {securityHeaders} from './lib/security-headers.mjs';
import {writeDatabase} from './lib/db-write.mjs';
import {databaseFailure,withDatabaseRequest,withDatabaseAuthorization} from './lib/database-admission.mjs';
import {withErrorLogging} from './lib/error-log.mjs';
import {robotsForPage} from './lib/site-config.mjs';
import { defineMiddleware } from 'astro:middleware';
import type {MiddlewareHandler} from 'astro';
import type {LegacyAdminSession} from './lib/session-types';
import { digest } from './lib/core.mjs';
import {legacyPath} from './lib/public-routes.mjs';
import {originalMedia} from './lib/media-cache.mjs';
import {clearSoftwareVersionCache} from './lib/software-versions.mjs';
import {DATA_DIR} from './lib/db.mjs';
import { one } from './lib/db.mjs';
import {readMemberSession,memberAdminSession,legacyGooglePath,memberCookieOptions} from './lib/member-auth.mjs';
import {relativeLinkResponse,relativeLinks} from './lib/relative-links.mjs';
import {maintenanceState} from './lib/site-settings.mjs';
import {newsroomTokenAllows,newsroomPrincipal,newsroomTokenValid} from './lib/newsroom-token.mjs';
let cacheGeneration='';
const handleRequest:MiddlewareHandler=async(context,next)=>{
  const {request,url,cookies,locals}=context;
  const generation=String(one<{value:string}>("SELECT value FROM settings WHERE key='background_cache_generation'")?.value||'');
  if(generation!==cacheGeneration){originalMedia.clear();clearHtmlCache();await clearSoftwareVersionCache(DATA_DIR);cacheGeneration=generation;}
  const googlePath=legacyGooglePath(url);
  if(['GET','HEAD'].includes(request.method)&&googlePath)return context.rewrite(googlePath);
  if(['GET','HEAD'].includes(request.method)&&!/^\/(?:api|admin|_theme|tema-servis|tema|media|avatar)(?:\/|$)/.test(url.pathname)){
    const target=legacyPath(url);if(target&&target!==url.pathname+url.search)return context.redirect(target,301);
  }
  if(['GET','HEAD'].includes(request.method)&&/^\/_theme\/(native-news|search)$/.test(url.pathname))return context.rewrite('/tema-servis/'+url.pathname.split('/').pop()+url.search);
  const raw=cookies.get('arena_admin')?.value;
  const session=raw?one<LegacyAdminSession>('SELECT s.*,a.username FROM sessions s JOIN admins a ON a.id=s.admin_id WHERE token_hash=? AND expires_at>?',digest(raw),Math.floor(Date.now()/1000)):null;
  const memberRaw=cookies.get('arena_member')?.value;
  let member=readMemberSession(memberRaw,undefined,{upgrade:false});
  if(member&&member.expires_at!==0){try{member=await writeDatabase(()=>readMemberSession(memberRaw),{signal:request.signal});}catch(error){if(!databaseFailure(error))throw error;}}
  // The automation token is honoured only on its listed routes and methods, never beside a human session.
  const automation=!member&&!session&&newsroomTokenAllows(url.pathname,request.method)?newsroomPrincipal(request.headers.get('authorization')):null;
  const admin=memberAdminSession(member)||session||automation;
  locals.admin=admin;
  locals.member=member;
  if(member&&memberRaw)cookies.set('arena_member',memberRaw,memberCookieOptions);
  if(!['GET','HEAD','OPTIONS'].includes(request.method)) {
    if(request.headers.get('origin')!==url.origin) return new Response('Geçersiz istek kaynağı',{status:403});
    if(url.pathname!=='/api/security-report'&&Number(request.headers.get('content-length')||0)>16*1024*1024) return new Response('Dosya çok büyük',{status:413});
  }
  const publicLikes=/^\/api\/post-likes\/[1-9]\d*$/.test(url.pathname)&&['GET','POST'].includes(request.method);
  const publicAdvisor=url.pathname==='/api/ne-oynasam'&&request.method==='GET';
  const requiresAdmin=!publicAdvisor&&url.pathname!=='/api/takvim'&&!publicLikes&&(url.pathname.startsWith('/admin')||url.pathname.startsWith('/api/')) && !['/admin/giris','/admin/dogrula','/api/login','/api/security-report'].includes(url.pathname) && !/^\/api\/polls\/[1-9]\d*(?:\/vote)?\/?$/.test(url.pathname);
  if(requiresAdmin&&!admin) {
    if(url.pathname.startsWith('/api/'))return adminUnauthorized();
    return context.redirect(isStaff(member?.role)?'/admin/dogrula':'/admin/giris',303);
  }
  if(admin&&requiresAdmin&&!routeAllowed(admin,url.pathname.replace(/\/$/, '')||'/',request.method))return permissionDenied();
  if(admin&&url.pathname==='/admin'&&principalRole(admin)!=='admin'&&principalRole(admin)!=='automation')return context.redirect(staffHome(admin),303);
  const protectedAdmin=admin&&requiresAdmin;
  const authorize=()=>{
    if(!admin)throw new AdminAuthorizationError();
    const valid='auth_kind' in admin&&admin.auth_kind==='newsroom'
      ?newsroomTokenValid(admin.token_hash)
      :'auth_kind' in admin&&admin.auth_kind==='member'
      ?memberAdminSession(readMemberSession(memberRaw,undefined,{upgrade:false}))?.token_hash===admin.token_hash&&principalRole(memberAdminSession(readMemberSession(memberRaw,undefined,{upgrade:false})))===principalRole(admin)
      :!!one('SELECT 1 FROM sessions WHERE token_hash=? AND expires_at>?',admin.token_hash,Math.floor(Date.now()/1000));
    if(!valid)throw new AdminAuthorizationError();
  };
  const response=await measureAsync('ssr',()=>protectedAdmin?withDatabaseAuthorization(authorize,next)
    :!admin&&!member&&['GET','HEAD'].includes(request.method)?admitGame(url.pathname,next,request.signal):next());
  if(!response.headers.has('X-Robots-Tag'))response.headers.set('X-Robots-Tag',robotsForPage(url.pathname,response.status,url.searchParams.has('preview')));
  response.headers.set('X-Content-Type-Options','nosniff');
  if(url.pathname.startsWith('/auth/google'))response.headers.set('Referrer-Policy','no-referrer');
  else if(!response.headers.has('Referrer-Policy'))response.headers.set('Referrer-Policy','strict-origin-when-cross-origin');
  if(session||locals.member||/^\/(?:admin|api|auth|bakim-modu|giris|kayit|parolami-unuttum|parola-sifirla|eposta-dogrula|hesabim)(?:\/|$)/.test(url.pathname)) response.headers.set('Cache-Control','private, no-store');
  // Default browser privacy headers are applied after the internal cache boundary.
  return response;
};
// Maintenance mode runs before the HTML cache so cached articles are hidden too.
async function maintenanceResponse(context){
 const {url,request,cookies}=context;
 if(!['GET','HEAD'].includes(request.method)||/^\/(?:admin|api|auth|bakim-modu|_astro|_theme|tema-servis|tema|media|avatar|emoji-images)(?:\/|$)|^\/(?:robots\.txt|favicon)/.test(url.pathname))return null;
 const state=maintenanceState();if(!state.enabled||legacyGooglePath(url))return null;
 const raw=cookies.get('arena_admin')?.value;
 if(raw&&one('SELECT 1 FROM sessions WHERE token_hash=? AND expires_at>?',digest(raw),Math.floor(Date.now()/1000)))return null;
 const page=await context.rewrite('/bakim-modu');
 // Header and footer links are made origin-relative so local and staging hosts stay on the same site.
 const html=relativeLinks(await page.text());
 const headers=new Headers(page.headers);headers.delete('content-length');
 return new Response(request.method==='HEAD'?null:html,{status:page.status,headers});
}
if(process.env.ARENA_GAME_READS==='1')gameReader.start();

export const onRequest=defineMiddleware(async(context,next)=>withRequestPerformance(context.url.pathname,async()=>{
 if(context.isPrerendered&&context.url.pathname.startsWith('/tema/font-layout/'))return next();
 const response=securityHeaders(await withDatabaseRequest(context.request,()=>withErrorLogging(context,async()=>{
  const blocked=await maintenanceResponse(context);if(blocked)return blocked;
  return withHtmlCache(context,async()=>relativeLinkResponse(await writingResponse(await handleRequest(context,next))));
 })));
 // The internal pilot never enables shared HTTP/CDN caching.
 if(response.headers.get('content-type')?.includes('text/html')&&!response.headers.has('Cache-Control'))response.headers.set('Cache-Control',context.locals.htmlCacheHasPolls?'private, no-store':'private, no-cache');
 return enforceHtmlPrivacy(context.request,response,{setCookie:!context.cookies.headers().next().done});
}));
