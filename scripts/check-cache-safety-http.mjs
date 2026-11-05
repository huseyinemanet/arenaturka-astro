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
 let log='';child=spawn(process.execPath,['dist/server/entry.mjs'],{env:{PATH:process.env.PATH,DATA_DIR:dir,ARENA_SCHEMA_PREPARED:'1',HOST:'127.0.0.1',PORT:String(port),SITE_ENV:'production',PUBLIC_SITE_URL:'https://arenaturka.com'},stdio:['ignore','pipe','pipe']});child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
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
 console.log(JSON.stringify({result:'pass',publicRoutes:assertions,checks:['anonymous/member/admin isolation','SEO equivalence','empty common tokens','private no-JS form and guest/member submissions','poll cookie and vote isolation','draft and preview','invalid/expired sessions','Authorization','query','redirect/error','sitemap/rss']},null,2));
}finally{
 if(child&&child.exitCode===null){child.kill('SIGTERM');await once(child,'exit');}
 if(db)db.close();rmSync(dir,{recursive:true,force:true});
}
