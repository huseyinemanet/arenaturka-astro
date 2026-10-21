import {securityHeaders} from './lib/security-headers.mjs';
import {writeDatabase} from './lib/db-write.mjs';
import {databaseFailure,withDatabaseRequest} from './lib/database-admission.mjs';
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
let cacheGeneration='';
const handleRequest:MiddlewareHandler=async(context,next)=>{
  const {request,url,cookies,locals}=context;
  const generation=String(one<{value:string}>("SELECT value FROM settings WHERE key='background_cache_generation'")?.value||'');
  if(generation!==cacheGeneration){originalMedia.clear();await clearSoftwareVersionCache(DATA_DIR);cacheGeneration=generation;}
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
  const admin=memberAdminSession(member)||session;
  locals.admin=admin;
  locals.member=member;
  if(member&&memberRaw)cookies.set('arena_member',memberRaw,memberCookieOptions);
  if(!['GET','HEAD','OPTIONS'].includes(request.method)) {
    if(request.headers.get('origin')!==url.origin) return new Response('Geçersiz istek kaynağı',{status:403});
    if(url.pathname!=='/api/security-report'&&Number(request.headers.get('content-length')||0)>16*1024*1024) return new Response('Dosya çok büyük',{status:413});
  }
  if((url.pathname.startsWith('/admin')||url.pathname.startsWith('/api/')) && !['/admin/giris','/admin/dogrula','/api/login','/api/security-report'].includes(url.pathname) && !/^\/api\/polls\/[1-9]\d*(?:\/vote)?\/?$/.test(url.pathname) && !admin) {
    if(url.pathname.startsWith('/api/'))return Response.json({ok:false,message:'Yönetici doğrulaman sona erdi. Bu sayfadaki verileri koruyarak başka bir sekmede /admin/dogrula adresini aç.',reauthenticate:'/admin/dogrula'},{status:401,headers:{'Cache-Control':'private, no-store'}});
    return context.redirect(member?.role==='admin'?'/admin/dogrula':'/admin/giris',303);
  }
  const response=await next();
  response.headers.set('X-Robots-Tag',robotsForPage(url.pathname,response.status,url.searchParams.has('preview')));
  response.headers.set('X-Content-Type-Options','nosniff');
  if(!response.headers.has('Referrer-Policy'))response.headers.set('Referrer-Policy','strict-origin-when-cross-origin');
  if(session||locals.member||/^\/(?:admin|api|auth|giris|kayit|parolami-unuttum|parola-sifirla|eposta-dogrula|hesabim)(?:\/|$)/.test(url.pathname)) response.headers.set('Cache-Control','private, no-store');
  else if(response.headers.get('content-type')?.includes('text/html')&&!response.headers.has('Cache-Control'))response.headers.set('Cache-Control','private, no-cache');
  return response;
};
export const onRequest=defineMiddleware(async(context,next)=>securityHeaders(await withDatabaseRequest(context.request,()=>withErrorLogging(context,()=>handleRequest(context,next)))));
