import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {OAuth2Client} from 'google-auth-library';
const dir=mkdtempSync(join(tmpdir(),'arena-auth-'));process.env.DATA_DIR=dir;
process.env.GOOGLE_OAUTH_CLIENT_ID='test-client';process.env.GOOGLE_OAUTH_CLIENT_SECRET='test-secret';
const {db,run,one}=await import('../src/lib/db.mjs');
const auth=await import('../src/lib/member-auth.mjs');
for(const [id,email,active]of [[1,'member@gmail.com',1],[2,'blocked@gmail.com',0],[3,'external@example.com',1],[4,'duplicate@gmail.com',1],[5,'duplicate@gmail.com',1]])run('INSERT INTO members(id,login,display_name,email,registered_at,source_active) VALUES(?,?,?,?,1,?)',id,'member'+id,'Üye '+id,email,active);
test('Google preserves the authorized main-domain callback and canonical entry',()=>{
 assert.equal(auth.googleCallback(),'https://arenaturka.com/index.php?action=googleoauth;sa=callback');
 assert.equal(auth.googleLoginHref(),'/auth/google');
});
test('Google flow uses PKCE, nonce, same-browser single-use state and safe returns',()=>{
 for(const bad of ['https://evil.test','//evil.test','/\\evil.test','/admin','/auth/google','/giris'])assert.equal(auth.safeReturn(bad),'/');
 const flow=auth.beginGoogle('/haber#yorumlar',100),url=new URL(flow.url),state=url.searchParams.get('state');
 assert.equal(url.searchParams.get('code_challenge_method'),'S256');assert(url.searchParams.get('nonce'));assert.equal(url.searchParams.get('scope'),'openid email');
 assert.equal(auth.consumeGoogleState(state,'x'.repeat(64),101),null);
 assert.equal(auth.consumeGoogleState(state,flow.browser,101).return_to,'/haber#yorumlar');assert.equal(auth.consumeGoogleState(state,flow.browser,101),null);
 const expired=auth.beginGoogle('/',100);assert.equal(auth.consumeGoogleState(new URL(expired.url).searchParams.get('state'),expired.browser,701),null);
});
test('Existing active unique members can link, imported subjects remain authoritative, and registration stays closed',()=>{
 const count=one('SELECT COUNT(*) n FROM members').n;
 for(const p of [{sub:'bad',email:'member@gmail.com',email_verified:false},{sub:'unknown',email:'unknown@gmail.com',email_verified:true},{sub:'blocked',email:'blocked@gmail.com',email_verified:true},{sub:'duplicate',email:'duplicate@gmail.com',email_verified:true},{sub:'external',email:'external@example.com',email_verified:true}])assert.equal(auth.memberForGoogle(p),null);
 assert.equal(auth.memberForGoogle({sub:'google-1',email:'member@gmail.com',email_verified:true}).id,1);
 assert.equal(auth.memberForGoogle({sub:'other-sub',email:'member@gmail.com',email_verified:true}),null);
 run("INSERT INTO google_accounts VALUES('imported-external',3,1)");assert.equal(auth.memberForGoogle({sub:'imported-external',email:'changed@example.com',email_verified:true}).id,3);
 assert.equal(one('SELECT COUNT(*) n FROM members').n,count);assert.equal(one('SELECT COUNT(*) n FROM admins').n,0);
});
test('Callback validates nonce, grants only member access and rejects replay; logout requires CSRF',async(t)=>{
 const {GET}=await import('../src/pages/auth/google/callback.ts');let payload;
 t.mock.method(OAuth2Client.prototype,'getToken',async()=>({tokens:{id_token:'test-token'}}));
 t.mock.method(OAuth2Client.prototype,'verifyIdToken',async()=>({getPayload:()=>payload}));
 const flow=auth.beginGoogle('/haber'),state=new URL(flow.url).searchParams.get('state');
 payload={sub:'google-1',email:'member@gmail.com',email_verified:true,nonce:one('SELECT nonce FROM oauth_states ORDER BY rowid DESC LIMIT 1').nonce};
 const saved={},cookies={get:()=>({value:flow.browser}),delete:()=>{},set:(name,value,opts)=>saved[name]={value,opts}};
 const redirect=(to,status)=>new Response(null,{status,headers:{Location:to}});
 const context={request:new Request('https://arenaturka.com/auth/google/callback'),url:new URL('https://arenaturka.com/auth/google/callback?state='+state+'&code=test'),cookies,redirect};
 assert.equal((await GET(context)).headers.get('location'),'/haber');assert(saved.arena_member.opts.httpOnly);assert(saved.arena_member.opts.secure);assert.equal(saved.arena_member.opts.sameSite,'lax');
 assert.equal(auth.readMemberSession(saved.arena_member.value).member_id,1);assert.equal(one('SELECT COUNT(*) n FROM sessions').n,0);
 assert.equal((await GET(context)).headers.get('location'),'/giris?hata=dogrulama');
 const bad=auth.beginGoogle('/');payload.nonce='wrong';cookies.get=()=>({value:bad.browser});context.url=new URL('https://arenaturka.com/auth/google/callback?code=test&state='+new URL(bad.url).searchParams.get('state'));
 assert.equal((await GET(context)).headers.get('location'),'/giris?hata=dogrulama');
 const {POST}=await import('../src/pages/auth/logout.ts'),raw=saved.arena_member.value,member=auth.readMemberSession(raw),form=new FormData();form.set('csrf','wrong');
 const url=new URL('https://arenaturka.com/auth/logout'),make=()=>({url,locals:{member},cookies,redirect,request:new Request(url,{method:'POST',body:form,headers:{Origin:url.origin}})});
 assert.equal((await POST(make())).status,403);assert(auth.readMemberSession(raw));form.set('csrf',member.csrf);assert.equal((await POST(make())).status,303);assert.equal(auth.readMemberSession(raw),undefined);
 const persistent=auth.createMemberSession(1,1);assert(auth.readMemberSession(persistent,365*86400*20));
 run('UPDATE member_sessions SET expires_at=2 WHERE token_hash=?',auth.readMemberSession(persistent).token_hash);assert.equal(auth.readMemberSession(persistent,3),undefined);
});
test('Existing live sessions upgrade to no deadline; new-login cleanup preserves persistent sessions',()=>{
 const raw=auth.createMemberSession(1),row=auth.readMemberSession(raw);
 run('UPDATE member_sessions SET expires_at=? WHERE token_hash=?',200,row.token_hash);
 assert.equal(auth.readMemberSession(raw,100).expires_at,0);
 auth.createMemberSession(1,400);assert(auth.readMemberSession(raw,400));
 assert.equal(auth.memberCookieOptions.maxAge,400*86400);assert(auth.memberCookieOptions.secure);assert(auth.memberCookieOptions.httpOnly);
 run('DELETE FROM member_sessions WHERE token_hash=?',row.token_hash);assert.equal(auth.readMemberSession(raw,400),undefined);
});
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
test('Cancelled Google authorization preserves the return destination and cannot be replayed',async()=>{
 const {GET}=await import('../src/pages/auth/google/callback.ts');
 const flow=auth.beginGoogle('/haber#yorumlar'),state=new URL(flow.url).searchParams.get('state');
 const response=await GET({request:new Request('https://arenaturka.com/auth/google/callback'),url:new URL('https://arenaturka.com/auth/google/callback?error=access_denied&state='+state),cookies:{get:()=>({value:flow.browser}),delete:()=>{}},redirect:(to,status)=>new Response(null,{status,headers:{Location:to}})});
 assert.equal(response.status,303);assert.equal(response.headers.get('Location'),'/giris?hata=dogrulama&sonraki=%2Fhaber%23yorumlar');assert.equal(auth.consumeGoogleState(state,flow.browser),null);
});

test('Legacy Google callbacks with a code or provider error never restart authorization',async()=>{
 const {legacyGooglePath}=await import('../src/lib/member-auth.mjs');
 for(const query of ['action=googleoauth;sa=callback&state=s&code=c','action=googleoauth&state=s&code=c','action=googleoauth&state=s&error=access_denied']){
  const target=legacyGooglePath(new URL('https://arenaturka.com/index.php?'+query));
  assert(target.startsWith('/auth/google/callback?'));assert(target.includes('state=s'));
 }
 assert(legacyGooglePath(new URL('https://arenaturka.com/index.php?action=googleoauth;sa=start')).startsWith('/auth/google?'));
 assert.equal(legacyGooglePath(new URL('https://arenaturka.com/index.php?action=other')),null);
});


test('Login links preserve the originating path, query and comment anchor',()=>{
 const origin='https://arenaturka.com';
 for(const path of ['/', '/haberler?sayfa=2', '/oyun-haberi#yorumlar', '/arama?q=Türkçe&sayfa=2']){
  const url=new URL(path,origin),link=new URL(auth.memberLoginHref(url),origin);
  assert.equal(link.pathname,'/giris');assert.equal(link.searchParams.get('sonraki'),url.pathname+url.search+url.hash);
 }
 assert.equal(new URL(auth.memberLoginHref(new URL(origin+'/giris')),origin).searchParams.get('sonraki'),'/');
});
test('Login page carries the destination into both authentication methods and existing sessions',async()=>{
 const {loadMemberEntry}=await import('../src/lib/member-entry-page.mjs');
 const context=(path,member=null)=>({url:new URL('https://arenaturka.com'+path),request:new Request('https://arenaturka.com'+path),response:{headers:new Headers()},cookies:{get:()=>undefined,set:()=>{}},locals:{member}});
 assert.equal((await loadMemberEntry(context('/giris?sonraki=%2Fhaberler%3Fsayfa%3D2%23yorumlar'),'login')).next,'/haberler?sayfa=2#yorumlar');
 assert.equal((await loadMemberEntry(context('/giris?hata=dogrulama&sonraki=%2Fhaber'),'login')).next,'/haber');
 assert.equal((await loadMemberEntry(context('/giris?sonraki=%2Fhaber',{member_id:1}),'login')).redirect,'/haber');
 assert.equal((await loadMemberEntry(context('/giris'),'login')).next,'/');
 assert.equal((await loadMemberEntry(context('/giris?sonraki=https%3A%2F%2Fevil.test'),'login')).next,'/');
});

test('Google returns stay local after normalization and never restart login',()=>{
 for(const path of ['/a/..//example.test','/index.php?action=googleoauth;sa=start','/kayit','/%61uth/google','/%2Fexample.test'])assert.equal(auth.safeReturn(path),'/');
 assert.equal(auth.safeReturn('/haber?q=oyun#yorumlar'),'/haber?q=oyun#yorumlar');
});

test('Two Google tabs can finish independently and an unrelated callback leaves both intact',async()=>{
 const {GET:start}=await import('../src/pages/auth/google/index.ts');
 const {GET:finish}=await import('../src/pages/auth/google/callback.ts');
 const jar=new Map();
 const cookies={get:key=>jar.get(key),set:(key,value,opts)=>jar.set(key,{value,opts}),delete:key=>jar.delete(key)};
 const context=path=>{
  const url=new URL(path,'https://arenaturka.com');
  return {url,request:new Request(url),cookies,locals:{},redirect:(to,status)=>new Response(null,{status,headers:{Location:to}})};
 };
 const states=[];
 for(const path of ['/bir','/iki']){
  const response=await start(context('/auth/google?sonraki='+path));
  const state=new URL(response.headers.get('location')).searchParams.get('state');
  states.push(state);
  assert.deepEqual(jar.get(auth.googleFlowCookie(state)).opts,{...auth.cookieOptions,maxAge:600});
 }
 await finish(context('/auth/google/callback?error=access_denied'));
 assert.equal(jar.size,2);
 for(const [i,path] of ['bir','iki'].entries()){
  const result=await finish(context('/auth/google/callback?error=access_denied&state='+states[i]));
  assert.equal(result.headers.get('location'),'/giris?hata=dogrulama&sonraki=%2F'+path);
  assert.equal(jar.size,1-i);
 }
});

test('Failed session creation rolls back a first Google link',async()=>{
 const {writeDatabase}=await import('../src/lib/db-write.mjs');
 run("INSERT INTO members(id,login,display_name,email,registered_at,source_active) VALUES(77,'atomic','Atomic','atomic@gmail.com',1,1)");
 await assert.rejects(writeDatabase(()=>{
  assert.equal(auth.memberForGoogle({sub:'atomic',email:'atomic@gmail.com',email_verified:true}).id,77);
  throw new Error('session failed');
 }),/session failed/);
 assert.equal(one('SELECT member_id FROM google_accounts WHERE member_id=77'),undefined);
});
