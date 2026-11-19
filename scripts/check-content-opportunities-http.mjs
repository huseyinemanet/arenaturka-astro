import {request as httpRequest} from 'node:http';
function fetch(url,{method='GET',headers={},body}={}){return new Promise((resolve,reject)=>{const request=httpRequest(url,{method,headers},response=>{const chunks=[];response.on('data',chunk=>chunks.push(chunk));response.on('end',()=>{const h=new Headers();for(const [key,value]of Object.entries(response.headers))for(const item of Array.isArray(value)?value:[value])if(item!==undefined)h.append(key,item);resolve(new Response(Buffer.concat(chunks),{status:response.statusCode,headers:h}));});});request.on('error',reject);request.end(body?.toString());});}
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
// Run after a fresh build: node scripts/check-content-opportunities-http.mjs.
test('built SEO opportunity HTTP validates authorization, CSRF, versions and refresh',async(t)=>{
 const dir=mkdtempSync(join(tmpdir(),'arena-ga4-http-'));process.env.DATA_DIR=dir;delete process.env.ARENA_SCHEMA_PREPARED;t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const {db}=await import('../src/lib/db.mjs');db.exec('PRAGMA busy_timeout=5000');const {digest}=await import('../src/lib/core.mjs');
 const {createMemberSession}=await import('../src/lib/member-auth.mjs');
 const adminId=db.prepare("INSERT INTO admins(username,password_hash) VALUES('ga4-test','unused')").run().lastInsertRowid;
 db.prepare('INSERT INTO sessions(token_hash,admin_id,csrf,expires_at) VALUES(?,?,?,?)').run(digest('ga4-admin'),adminId,'fixture',Math.floor(Date.now()/1000)+3600);
 db.prepare("INSERT INTO members(id,login,display_name,email,registered_at,role,source_active) VALUES(900001,'ga4-member','Fixture','ga4@example.test',1,'member',1)").run();
 const member=createMemberSession(900001);
 db.prepare("INSERT INTO members(id,login,display_name,email,registered_at,role,source_active) VALUES(900002,'ga4-elevated','Fixture','ga4-elevated@example.test',1,'admin',1)").run();
 const elevated=createMemberSession(900002);db.prepare('DELETE FROM admin_elevations WHERE session_hash=?').run(digest(elevated));
 const socket=createServer();await new Promise(resolve=>socket.listen(0,'127.0.0.1',resolve));const port=socket.address().port;await new Promise(resolve=>socket.close(resolve));
 const child=spawn(process.execPath,['dist/server/entry.mjs'],{env:{...process.env,DATA_DIR:dir,HOST:'127.0.0.1',PORT:String(port),GA4_PROPERTY_ID:'',GA4_SERVICE_ACCOUNT_JSON:''},stdio:'ignore'});
 try{
  const base=`http://127.0.0.1:${port}`;let ready=false;
  for(let i=0;i<100;i++){try{await fetch(base+'/api/content-opportunities');ready=true;break;}catch{await new Promise(resolve=>setTimeout(resolve,100));}}assert(ready);
  for(const cookie of ['',`arena_member=${member}`,`arena_member=${elevated}`,'arena_admin=invalid'])for(const kind of ['content-opportunities','content-opportunities?post=1']){const r=await fetch(base+'/api/'+kind,{headers:{cookie},redirect:'manual'});assert.equal(r.status,401);assert.equal(r.headers.get('cache-control'),'private, no-store');}
  const headers={cookie:'arena_admin=ga4-admin','Content-Type':'application/json','X-CSRF-Token':'fixture',Origin:'https://arenaturka.com',Host:'arenaturka.com','X-Forwarded-Proto':'https'};
  const get=await fetch(base+'/api/content-opportunities',{headers});assert.equal(get.status,200);assert.equal(get.headers.get('cache-control'),'private, no-store');assert.deepEqual((await get.json()).items,[]);
  const page=await fetch(base+'/admin/icerik-firsatlari',{headers});assert.equal(page.status,200);assert.ok((await page.text()).includes('İçerik Fırsatları'), 'Expected the content opportunities page title');
  const post=(body,extra={})=>fetch(base+'/api/content-opportunities',{method:'POST',headers:{...headers,...extra},body:JSON.stringify(body)});
  assert.equal((await post({action:'refresh'},{'X-CSRF-Token':'invalid'})).status,403);
  assert.equal((await post({action:'refresh'},{Origin:'https://evil.test'})).status,403);
  assert.equal((await post({action:'refresh'})).status,200);
  assert.equal((await post({key:'x'.repeat(64),state:'ignored',version:0})).status,400);
  assert.equal((await post(null)).status,400);
  assert.equal((await post({action:'refresh',padding:'a'.repeat(3000)})).status,413);
  db.prepare("INSERT INTO categories(id,name,slug) VALUES(900001,'Fixture','fixture')").run();
  db.prepare("INSERT INTO posts(id,title,slug,content,category_id,author_id,created_at,updated_at) VALUES(900001,'Fixture','fixture-opportunity','test',900001,900001,1,1)").run();
  const metric={keys:['https://arenaturka.com/fixture-opportunity'],impressions:1000,clicks:10,ctr:.01,position:5};
  const fixture={current:{startDate:'2026-10-01',endDate:'2026-10-28'},previous:{startDate:'2026-09-03',endDate:'2026-09-30'},limit:5000,current_page:[metric],previous_page:[],current_query:[],previous_query:[]};
  db.prepare('UPDATE seo_opportunity_snapshot SET payload=?,updated_at=?').run(JSON.stringify(fixture),Date.now());
  const listing=await (await fetch(base+'/api/content-opportunities',{headers})).json();const item=listing.items[0];assert(item);
  assert.equal((await post({key:item.key,state:'reviewed',version:0})).status,200);
  assert.equal((await post({key:item.key,state:'ignored',version:0})).status,409);
  const changed=await (await fetch(base+'/api/content-opportunities',{headers})).json();assert.equal(changed.items.find(i=>i.key===item.key).state,'reviewed');
  const detail=await fetch(base+'/api/content-opportunities?post=900001',{headers});assert.equal(detail.status,503);assert.deepEqual(await detail.json(),{code:'setup'});
  assert.equal((await fetch(base+'/api/content-opportunities?post=bad',{headers})).status,400);
  db.prepare('UPDATE sessions SET expires_at=1 WHERE token_hash=?').run(digest('ga4-admin'));assert.equal((await fetch(base+'/api/content-opportunities',{headers:{cookie:'arena_admin=ga4-admin'}})).status,401);
 }finally{child.kill('SIGTERM');await new Promise(resolve=>child.once('exit',resolve));db.close();rmSync(dir,{recursive:true,force:true});}
});
