import {request as httpRequest} from 'node:http';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
// Always creates synthetic data and a private child server. Never targets live data.
const dir=mkdtempSync(join(tmpdir(),'arena-likes-http-'));process.env.DATA_DIR=dir;delete process.env.ARENA_SCHEMA_PREPARED;
const {db,run}=await import('../src/lib/db.mjs');
db.exec('PRAGMA busy_timeout=5000');
const {hashMemberPassword}=await import('../src/lib/member-credentials.mjs');
const now=Math.floor(Date.now()/1000);
run("INSERT INTO members(id,login,display_name,email,registered_at,source_active) VALUES(1,'reader','Reader','reader@example.test',?,1)",now);
run('INSERT INTO member_credentials(member_id,password_hash,verified_email,verified_at) VALUES(1,?,?,?)',await hashMemberPassword('fixture-like-password'),'reader@example.test',now);
run("INSERT INTO categories(id,name,slug) VALUES(1,'Fixture','fixture')");
for(const id of [1,2,3])run('INSERT INTO posts(id,title,slug,content,category_id,author_id,status,created_at,updated_at) VALUES(?,?,?,?,1,1,?,?,?)',id,'Like fixture '+id,'like-fixture-'+id,'<p>Body</p>',id===3?'draft':'published',now,now);
const socket=createServer();await new Promise(resolve=>socket.listen(0,'127.0.0.1',resolve));const port=socket.address().port;await new Promise(resolve=>socket.close(resolve));
let child,output='';const base='http://127.0.0.1:'+port;
function call(path,{method='GET',cookies='',data,headers={}}={}){return new Promise((resolve,reject)=>{const req=httpRequest(base+path,{method,headers:{Host:'arenaturka.com','X-Forwarded-Proto':'https',Origin:'https://arenaturka.com',cookie:cookies,...(data?{'Content-Type':'application/json'}:{}),...headers}},res=>{const chunks=[];res.on('data',chunk=>chunks.push(chunk));res.on('end',()=>resolve(new Response(Buffer.concat(chunks),{status:res.statusCode,headers:res.headers})));});req.on('error',reject);req.end(data);});}
async function start(){child=spawn(process.execPath,['dist/server/entry.mjs'],{env:{...process.env,DATA_DIR:dir,HOST:'127.0.0.1',PORT:String(port)},stdio:['ignore','pipe','pipe']});child.stdout.on('data',d=>output+=d);child.stderr.on('data',d=>output+=d);for(let i=0;i<150;i++){try{await call('/api/post-likes/1');return;}catch{if(child.exitCode!==null)throw new Error(output);await new Promise(r=>setTimeout(r,100));}}throw new Error(output);}
async function stop(){if(child&&child.exitCode===null){child.kill('SIGTERM');await new Promise(resolve=>child.once('exit',resolve));}}
const cookieFrom=(res,name)=>res.headers.get('set-cookie')?.match(new RegExp('(?:^|,\\s*)'+name+'=([^;]*)'))?.[1];
const state=async(cookies,id=1)=>(await call('/api/post-likes/'+id,{cookies})).json();
const like=(cookies,csrf,liked=true,id=1,headers={})=>call('/api/post-likes/'+id,{method:'POST',cookies,data:JSON.stringify({csrf,liked}),headers});
try{
 await start();
 const initial=await call('/api/post-likes/1');assert.equal(initial.status,200);assert.match(initial.headers.get('cache-control'),/no-store/);
 const guest='arena_like_visitor='+cookieFrom(initial,'arena_like_visitor'),initialState=await initial.json();assert(initialState.csrf);
 assert.equal((await like(guest,initialState.csrf,true,1,{Origin:'https://evil.test'})).status,403);
 assert.equal((await like(guest,'a'.repeat(64))).status,403);
 const concurrent=await Promise.all(Array.from({length:8},()=>like(guest,initialState.csrf)));assert(concurrent.every(r=>r.status===200));assert.equal((await state(guest)).count,1);
 assert.equal((await like(guest,initialState.csrf,true,2)).status,200);assert.equal((await like(guest,initialState.csrf,true,3)).status,404);
 await stop();await start();assert.equal((await state(guest)).liked,true);assert.equal((await state(guest)).count,1);
 // Actual password login must merge both articles, not just whichever is viewed.
 const form=await call('/giris',{cookies:guest}),auth=cookieFrom(form,'arena_auth_form');assert(auth);
 const login=await call('/giris',{method:'POST',cookies:guest+'; arena_auth_form='+auth,headers:{'Content-Type':'application/x-www-form-urlencoded'},data:new URLSearchParams({action:'login',csrf:auth,email:'reader@example.test',password:'fixture-like-password',sonraki:'/like-fixture-1'}).toString()});
 assert.equal(login.status,303,await login.clone().text());const member='arena_member='+cookieFrom(login,'arena_member');assert(!member.endsWith('undefined'));
 for(const id of [1,2]){const current=await state(member,id);assert.equal(current.liked,true);assert.equal(current.count,1);}
 assert.equal((await like(guest,initialState.csrf)).status,403);
 const html=await (await call('/like-fixture-1')).text();assert(html.includes('data-post-like="1"'));assert(html.includes('data-like-button'));assert(!html.includes(initialState.csrf));
 const account=await call('/hesabim',{cookies:member});assert.equal(account.status,200);assert.match(account.headers.get('cache-control'),/no-store/);const accountHtml=await account.text();assert(accountHtml.includes('Beğendiğim yazılar'));assert(accountHtml.includes('/like-fixture-1'));assert(accountHtml.includes('/like-fixture-2'));assert(!accountHtml.includes('/like-fixture-3'));assert.equal((await call('/hesabim')).status,303);
 const current=await state(member);assert.equal((await like(member,current.csrf,false)).status,200);assert.equal((await state(member)).count,0);
 console.log('PASS post likes HTTP: guest/member access, CSRF/Origin, concurrent retries, restart persistence, actual login merge, retired guest, private state, unlike');
}finally{await stop();db.close();rmSync(dir,{recursive:true,force:true});}
