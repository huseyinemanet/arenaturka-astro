// Production-build HTTP isolation check. Creates and removes its own local data;
// never accepts a remote target, never starts workers or sends external mail.
import assert from 'node:assert/strict';
import {request as httpRequest} from 'node:http';
function fetch(url,{method='GET',headers={},body}={}){return new Promise((resolve,reject)=>{const request=httpRequest(url,{method,headers},response=>{const chunks=[];response.on('data',chunk=>chunks.push(chunk));response.on('end',()=>{const h=new Headers();for(const [key,value]of Object.entries(response.headers))for(const item of Array.isArray(value)?value:[value])if(item!==undefined)h.append(key,item);resolve(new Response(Buffer.concat(chunks),{status:response.statusCode,headers:h}));});});request.on('error',reject);request.end(body?.toString());});}
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {parseDocument} from 'htmlparser2';
import {findAll,textContent} from 'domutils';
delete process.env.ARENA_SCHEMA_PREPARED;
const dir=mkdtempSync(join(tmpdir(),'arena-cache-http-'));process.env.DATA_DIR=dir;
let child,db;
try{
 const database=await import('../src/lib/db.mjs');db=database.db;const {run,one}=database;
 const {createMemberSession,readMemberSession}=await import('../src/lib/member-auth.mjs');
 const {digest}=await import('../src/lib/core.mjs');
 const {savePoll,changePoll}=await import('../src/lib/polls.mjs');
 const {validCommentToken}=await import('../src/lib/guest-comments.mjs');
 run("INSERT INTO members(id,login,display_name,email,registered_at) VALUES(1,'author','Public author','author@example.test',1),(2,'private-member','PrivateMemberSentinel','private@example.test',1)");
 run("INSERT INTO categories VALUES(1,'Test','','test')");
 for(let id=1;id<=35;id++)run("INSERT INTO posts(id,title,slug,content,excerpt,category_id,author_id,created_at,updated_at,status) VALUES(?,?,?,'<p>Public body fixture.</p>','Public excerpt',1,1,?,?,?)",id,'Public title '+id,'fixture-'+id,1700000000+id,1700000000+id,id===35?'draft':'published');
 for(let id=1;id<=31;id++)run("INSERT INTO comments(id,post_id,author_id,author_name,content,created_at,status) VALUES(?,34,1,'Public author',?,?,'approved')",id,'<p>Visible comment '+id+'</p>',1700000000+id);
 const rawMember=createMemberSession(2),member=readMemberSession(rawMember);
 const expiredMember='e'.repeat(64);run('INSERT INTO member_sessions VALUES(?,2,?,1)',digest(expiredMember),'expired-member-csrf');
 const rawAdmin='fixture-admin-session';run("INSERT INTO admins VALUES(1,'PrivateAdminSentinel','unused')");run('INSERT INTO sessions VALUES(?,1,?,?)',digest(rawAdmin),'private-admin-csrf',Math.floor(Date.now()/1000)+3600);
 run('INSERT INTO sessions VALUES(?,1,?,1)',digest('expired-admin'),'expired-csrf');
 const pollId=savePoll({question:'Public poll fixture?',options:'["One","Two"]',status:'published',duration_seconds:604800}).id;assert(pollId);
 const portServer=createServer();portServer.listen(0,'127.0.0.1');await once(portServer,'listening');const port=portServer.address().port;await new Promise(resolve=>portServer.close(resolve));
 let log='';child=spawn(process.execPath,['dist/server/entry.mjs'],{env:{...Object.fromEntries(Object.entries(process.env).filter(([key])=>key.startsWith('ARENA_HTML_CACHE_'))),PATH:process.env.PATH,DATA_DIR:dir,ARENA_SCHEMA_PREPARED:'1',ARENA_HTML_CACHE:process.env.ARENA_TEST_HTML_CACHE||'0',ARENA_PERFORMANCE:'1',HOST:'127.0.0.1',PORT:String(port),SITE_ENV:'production',PUBLIC_SITE_URL:'https://arenaturka.com'},stdio:['ignore','pipe','pipe']});child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 const base='http://127.0.0.1:'+port;
 const get=async(path,headers={},init={})=>{const response=await fetch(base+path,{headers:{Host:'arenaturka.com','X-Forwarded-Proto':'https',...headers},redirect:'manual',...init});return {response,html:await response.text()};};
 let ready=false;for(let n=0;n<100;n++){try{await get('/robots.txt');ready=true;break;}catch{if(child.exitCode!==null)break;await new Promise(r=>setTimeout(r,100));}}assert(ready,'Runtime did not start: '+log.slice(-2000));
 const privateResponse=r=>assert.equal(r.headers.get('cache-control'),'private, no-store');
 const seo=html=>findAll(n=>n.name==='title'||n.name==='link'&&n.attribs.rel==='canonical'||n.name==='meta'&&['description','robots'].includes(n.attribs.name)||n.name==='script'&&n.attribs.type==='application/ld+json',parseDocument(html).children).map(n=>[n.name,n.attribs,textContent(n)]);
 const secrets=['PrivateMemberSentinel','PrivateAdminSentinel',member.csrf,'private-admin-csrf','private@example.test'];
 const paths=['/','/haberler','/haberler/sayfa/2','/kategori/test','/fixture-34','/fixture-34/yorumlar/sayfa/2'];
 let assertions=0;
 for(const path of paths){
  const anonymous=await get(path);assert.equal(anonymous.response.status,200,path);assert.equal(anonymous.response.headers.get('set-cookie'),null,path);privateResponse(anonymous.response);for(const secret of secrets)assert(!anonymous.html.includes(secret));
  assert(!/name="(?:token|csrf)" value="[^"]+"/.test(anonymous.html));assert(!anonymous.html.includes('arena_poll_visitor'));
  const polls=findAll(n=>n.name==='script'&&'data-poll-data' in n.attribs,parseDocument(anonymous.html).children);assert(polls.length);for(const node of polls)for(const poll of JSON.parse(textContent(node))){assert.equal(poll.selected,null);assert.equal(poll.version,'');}
  for(const [cookie,sentinel] of [['arena_member='+rawMember,'PrivateMemberSentinel'],['arena_admin='+rawAdmin,'PrivateAdminSentinel']]){
   const personal=await get(path,{Cookie:cookie});assert.equal(personal.response.status,200);privateResponse(personal.response);assert(personal.html.includes(sentinel));assert.deepEqual(seo(personal.html),seo(anonymous.html));
  }
  const again=await get(path);for(const secret of secrets)assert(!again.html.includes(secret));assert.deepEqual(seo(again.html),seo(anonymous.html));assertions++;
 }
 for(const headers of [{Cookie:'arena_member=invalid'},{Cookie:'arena_admin=expired-admin'},{Cookie:'arena_member='+expiredMember},{Cookie:'arena_admin=invalid'},{Cookie:'unknown=value'},{Authorization:'Bearer invalid'}]){const r=await get('/fixture-34',headers);assert.equal(r.response.status,200);privateResponse(r.response);for(const secret of secrets)assert(!r.html.includes(secret));}
 for(const path of ['/fixture-34?preview','/fixture-34?token=sentinel','/fixture-34?utm_source=test','/missing-fixture','/admin','/api/polls/bad','/yazi/fixture-34']){const r=await get(path);privateResponse(r.response);}
 for(const cookie of ['', 'arena_member='+rawMember]){
  const shared=await get('/fixture-34',cookie?{Cookie:cookie}:{}),fallback=await get('/fixture-34?comment_form=1',cookie?{Cookie:cookie}:{});assert.equal(fallback.response.status,200);privateResponse(fallback.response);assert.deepEqual(seo(shared.html),seo(fallback.html));
  const token=fallback.html.match(/name="token" value="([^"]+)"/)?.[1];assert(validCommentToken(token,34));
  await new Promise(resolve=>setTimeout(resolve,2100));
  const form=new URLSearchParams({post_id:'34',token,comment:cookie?'Member HTTP comment fixture':'Guest HTTP comment fixture',name:'Guest fixture',email:'guest@example.test'});
  const submitted=await get('/yorum-gonder',{Cookie:cookie,Origin:'https://arenaturka.com','Content-Type':'application/x-www-form-urlencoded','X-Real-IP':cookie?'fixture-member':'fixture-guest'},{method:'POST',body:form});assert.equal(submitted.response.status,202);privateResponse(submitted.response);
  const saved=one('SELECT * FROM guest_comments ORDER BY id DESC LIMIT 1');assert.equal(saved.status,'pending');assert.equal(saved.member_id,cookie?2:null);assert.equal(saved.author_email,cookie?'private@example.test':'guest@example.test');
 }
 assert.equal((await get('/fixture-35')).response.status,404);assert.equal((await get('/fixture-35?preview')).response.status,404);
 const preview=await get('/fixture-35?preview',{Cookie:'arena_admin='+rawAdmin});assert.equal(preview.response.status,200);privateResponse(preview.response);assert(preview.response.headers.get('x-robots-tag').includes('noindex'));
 const tokenResult=await get('/tema-servis/comment-token?post_id=34');privateResponse(tokenResult.response);assert(validCommentToken(JSON.parse(tokenResult.html).token,34));
 const pollResult=await get('/api/polls/'+pollId);privateResponse(pollResult.response);const poll=JSON.parse(pollResult.html).poll,cookie=pollResult.response.headers.get('set-cookie').split(';')[0];assert(cookie.startsWith('arena_poll_visitor='));assert(poll.version);
 const voted=await get('/api/polls/'+pollId+'/vote',{Cookie:cookie,Origin:'https://arenaturka.com','Content-Type':'application/json'},{method:'POST',body:JSON.stringify({optionId:poll.options[0].id,version:poll.version})});assert.equal(voted.response.status,200);privateResponse(voted.response);
 const state=await get('/api/polls/'+pollId,{Cookie:cookie});assert.equal(JSON.parse(state.html).poll.selected,poll.options[0].id);privateResponse(state.response);
 const votedPage=await get('/fixture-34',{Cookie:cookie});privateResponse(votedPage.response);assert(!votedPage.html.includes('"selected":'+poll.options[0].id));assert(!votedPage.html.includes(poll.version));
 const noCookieState=await get('/api/polls/'+pollId);assert.equal(JSON.parse(noCookieState.html).poll.selected,null);
 changePoll(pollId,'close-poll');assert.equal((await get('/fixture-34')).response.headers.get('cache-control'),'private, no-cache');
 for(const path of ['/sitemap.xml','/rss.xml'])assert.equal((await get(path)).response.status,200);
 if(process.env.ARENA_TEST_HTML_CACHE==='1'){
  const metrics=async()=>JSON.parse((await get('/api/database-capacity',{Cookie:'arena_admin='+rawAdmin})).html).performance.htmlCache;
  // The administrator switch defaults to off: the cache machinery is present but serves and stores nothing.
  {const idle=await metrics();assert.equal(idle.on,false,'Switch defaults to off');await get('/fixture-34');await get('/fixture-34');const after=await metrics();assert.equal(after.HIT,idle.HIT,'Off switch never serves from memory');assert.equal(after.entries,0,'Off switch stores nothing');}
  run("INSERT OR REPLACE INTO settings(key,value) VALUES('html_cache_enabled','1')");
  const cold=await get('/fixture-34');const before=await metrics();const hot=await get('/fixture-34');assert.equal(hot.html,cold.html,'HIT preserves the complete processed HTML');const warmed=await metrics();assert(warmed.HIT>before.HIT,'Pilot must actually HIT');assert(warmed.entries>0);assert(warmed.storedBytes<=8388608);
  const burstBefore=await metrics();const burst=await Promise.all(Array.from({length:10},()=>get('/fixture-33')));for(const item of burst){assert.equal(item.response.status,200);assert.equal(item.html,burst[0].html);}const burstAfter=await metrics();assert.equal(burstAfter.MISS-burstBefore.MISS,1);assert.equal(burstAfter.HIT-burstBefore.HIT,9);
  await get('/fixture-34'); // Rewarm after the burst, including one-entry eviction tests.
  for(const headers of [{Cookie:'arena_member='+rawMember},{Cookie:'arena_admin='+rawAdmin},{Cookie:'arena_member=invalid'},{Authorization:'Bearer invalid'},{Host:'evil.invalid'},{'X-Forwarded-Host':'evil.invalid'},{'X-Forwarded-Proto':'http'},{Forwarded:'host=evil.invalid'},{'Cache-Control':'no-cache'},{'If-None-Match':'sentinel'}]){const hits=(await metrics()).HIT;await get('/fixture-34',headers);assert.equal((await metrics()).HIT,hits,'Personal/foreign-host request must bypass');}
  for(const path of ['/fixture-34?preview','/fixture-34?token=secret','/fixture-34?utm_source=x','/fixture-34?comment_form=1']){const hits=(await metrics()).HIT;await get(path);assert.equal((await metrics()).HIT,hits);}
  const visible=await get('/fixture-34');assert(visible.html.includes('Visible comment 1</p>'));db.exec("UPDATE comments SET status='hidden' WHERE id=1");assert(!(await get('/fixture-34')).html.includes('Visible comment 1</p>'));db.exec("UPDATE comments SET status='approved' WHERE id=1");assert((await get('/fixture-34')).html.includes('Visible comment 1</p>'));
  assert.equal((await get('/fixture-35')).response.status,404);db.exec("UPDATE posts SET status='published' WHERE id=35");assert.equal((await get('/fixture-35')).response.status,200);await get('/fixture-35');db.exec("UPDATE posts SET status='draft' WHERE id=35");assert.equal((await get('/fixture-35')).response.status,404);
  db.exec("BEGIN; UPDATE posts SET title='Rolled back sentinel' WHERE id=34");const during=await get('/fixture-34');assert(!during.html.includes('Rolled back sentinel'));db.exec('ROLLBACK');
  db.exec("BEGIN; INSERT INTO post_slug_history VALUES('fixture-34',34,1); UPDATE posts SET slug='fixture-renamed' WHERE id=34; COMMIT");const old=await get('/fixture-34');assert.equal(old.response.status,301);assert.equal((await get('/fixture-renamed')).response.status,200);await get('/fixture-renamed');
  db.exec("UPDATE posts SET status='draft' WHERE id=34");assert.equal((await get('/fixture-renamed')).response.status,404);
  db.exec("UPDATE posts SET status='published' WHERE id=34");await get('/fixture-renamed');await get('/fixture-renamed');
  db.exec('BEGIN; DELETE FROM comments WHERE post_id=34; DELETE FROM guest_comments WHERE post_id=34; DELETE FROM post_slug_history WHERE post_id=34; DELETE FROM posts WHERE id=34; COMMIT');assert.equal((await get('/fixture-renamed')).response.status,404);
  db.prepare("INSERT INTO posts(id,title,slug,content,excerpt,category_id,author_id,created_at,updated_at,status) VALUES(36,'Large fixture','fixture-large',?,'Large fixture',1,1,1700000000,1700000000,'published')").run('<p>'+'L'.repeat(600000)+'</p>');const beforeLarge=await metrics();const large=await get('/fixture-large');assert.equal(large.response.status,200);assert(Buffer.byteLength(large.html)>524288);const afterLarge=await metrics();assert(afterLarge.oversized>beforeLarge.oversized);assert.equal(afterLarge.entries,0,'Large response must never occupy the cache');
  const deadline=Math.floor(Date.now()/1000)+2;db.prepare('UPDATE polls SET closed_at=NULL,ends_at=? WHERE id=?').run(deadline,pollId);db.prepare("INSERT INTO settings(key,value) VALUES('comment_close_days','1') ON CONFLICT(key) DO UPDATE SET value='1'").run();db.prepare('UPDATE posts SET created_at=? WHERE id=33').run(deadline-86400);
  const open=await get('/fixture-33');privateResponse(open.response);assert(!open.html.includes('Bu haber için yorum süresi doldu.'));await new Promise(r=>setTimeout(r,Math.max(0,deadline*1000-Date.now()+100)));const closed=await get('/fixture-33');assert.equal(closed.response.headers.get('cache-control'),'private, no-cache');assert(closed.html.includes('Bu haber için yorum süresi doldu.'));
  const final=await metrics();assert(final.generationMismatch>0);assert.equal(final.waiters,0);console.log(JSON.stringify({pilot:'pass',metrics:final}));
 }
 console.log(JSON.stringify({result:'pass',publicRoutes:assertions,checks:['anonymous/member/admin isolation','SEO equivalence','empty common tokens','private no-JS form and guest/member submissions','poll cookie and vote isolation','draft and preview','invalid/expired sessions','Authorization','query','redirect/error','sitemap/rss']},null,2));
}finally{
 if(child&&child.exitCode===null){child.kill('SIGTERM');await once(child,'exit');}
 if(db)db.close();rmSync(dir,{recursive:true,force:true});
}
