import test from 'node:test';
import assert from 'node:assert/strict';
import {htmlRequestPolicy,htmlResponsePolicy,enforceHtmlPrivacy} from '../src/lib/html-cache-safety.mjs';
const request=(path='/',init={})=>new Request('https://arenaturka.com'+path,init);
const html=(status=200,headers={})=>new Response('fixture',{status,headers:{'Content-Type':'text/html',...headers}});
test('pre-lookup policy rejects every personalization source before session validation',()=>{
 for(const cookie of ['', 'arena_member=invalid','arena_member=expired','arena_admin=invalid','arena_admin=expired','arena_poll_visitor=visitor','arena_oauth=state','arena_auth_form=csrf','arena_google_signup=state','arena_contact=token','arena_contact_notice=notice','arena_partnership=token','arena_partnership_notice=notice','unknown=value']){
  const req=request('/',{headers:{Cookie:cookie}});assert.equal(htmlRequestPolicy(req).candidate,false);assert.equal(enforceHtmlPrivacy(req,html()).headers.get('cache-control'),'private, no-store');
 }
 for(const value of ['', 'Bearer invalid'])assert.equal(htmlRequestPolicy(request('/',{headers:{Authorization:value}})).candidate,false);
 for(const method of ['POST','PUT','DELETE','OPTIONS'])assert.equal(htmlRequestPolicy(request('/',{method})).candidate,false);
});
test('queries, private paths and unreviewed routes fail closed',()=>{
 for(const path of ['/%61dmin','//admin','/admin','/admin/giris','/api/polls/1','/auth/logout','/hesabim','/hesabim/onay?token=x','/giris','/kayit','/parolami-unuttum','/parola-sifirla?token=x','/eposta-dogrula?token=x','/iletisim','/is-birligi/teklif/x','/yorum-gonder','/yorum-bildir','/tema-servis/comment-token?post_id=1','/haber?preview','/haber?comment_form=1','/haber?token=x','/?utm_source=test','/arama/test','/profil/test']){
  assert.equal(htmlRequestPolicy(request(path)).candidate,false,path);assert.equal(enforceHtmlPrivacy(request(path),html()).headers.get('cache-control'),'private, no-store',path);
 }
 for(const path of ['/','/haberler','/haberler/sayfa/2','/kategori/oyun','/kategori/oyun/sayfa/2','/ornek-haber','/ornek-haber/yorumlar/sayfa/2'])assert.equal(htmlRequestPolicy(request(path)).candidate,true,path);
});
test('response gate rejects cookies, redirects, errors, private headers and unverified routes',()=>{
 for(const status of [201,301,302,303,307,308,400,401,403,404,409,429,500,503]){
  const res=html(status);assert.equal(htmlResponsePolicy(request(),res,{publicRouteVerified:true}).eligible,false);assert.equal(enforceHtmlPrivacy(request(),res).headers.get('cache-control'),'private, no-store');
 }
 for(const headers of [{'Set-Cookie':'arena_member=fixture'},{'Cache-Control':'private, no-cache'},{'Cache-Control':'no-store'},{'Cache-Control':'no-cache'},{Vary:'Cookie'},{'Content-Type':'application/json'}])assert.equal(htmlResponsePolicy(request(),html(200,headers),{publicRouteVerified:true}).eligible,false);
 assert.equal(htmlResponsePolicy(request(),html()).eligible,false);
 assert.equal(htmlResponsePolicy(request(),html(),{publicRouteVerified:true,setCookie:true}).eligible,false);
 assert.equal(enforceHtmlPrivacy(request(),html(),{setCookie:true}).headers.get('cache-control'),'private, no-store');
 // Only a future explicitly verified public response can pass; no current HTML
 // headers are changed to public and no storage is created by this policy.
 assert.equal(htmlResponsePolicy(request(),html(),{publicRouteVerified:true}).eligible,true);
 assert.equal(enforceHtmlPrivacy(request(),html(200,{'Cache-Control':'private, no-cache'})).headers.get('cache-control'),'private, no-cache');
 const asset=new Response('asset',{headers:{'Content-Type':'text/javascript','Cache-Control':'public, max-age=14400'}});
 assert.equal(enforceHtmlPrivacy(request('/tema/comments.js?v=1'),asset).headers.get('cache-control'),'public, max-age=14400');
});
test('inert analytics cookies do not block lookup but any other cookie still does',()=>{
 for(const cookie of ['_ga=GA1.1.1.1','_ga=GA1.1.1.1; _ga_AB12CD=GS1.1.x; _gid=g','cf_clearance=x; __cf_bm=y','_gcl_au=1.1; _gat_gtag_UA_1=1']){
  assert.equal(htmlRequestPolicy(request('/',{headers:{Cookie:cookie}})).candidate,true,cookie);
 }
 for(const cookie of ['_ga=1; arena_member=x','_ga=1; unknown=v','arena_admin=x; _ga=1','_ga','_gax=1','_ga_=1',';','_ga=1;arena_poll_visitor=v','__Host-arena_member=x'])
  assert.equal(htmlRequestPolicy(request('/',{headers:{Cookie:cookie}})).candidate,false,cookie);
});
