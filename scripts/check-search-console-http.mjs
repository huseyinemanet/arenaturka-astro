import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
// Run after a fresh build: node scripts/check-ga4-http.mjs.
test('built HTTP Search Console enforces anonymous/member/elevation boundaries and setup state',async(t)=>{
 const dir=mkdtempSync(join(tmpdir(),'arena-ga4-http-'));process.env.DATA_DIR=dir;t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const {db}=await import('../src/lib/db.mjs');const {digest}=await import('../src/lib/core.mjs');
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
  for(let i=0;i<100;i++){try{await fetch(base+'/api/search-console/realtime');ready=true;break;}catch{await new Promise(resolve=>setTimeout(resolve,100));}}assert(ready);
  for(const cookie of ['',`arena_member=${member}`,`arena_member=${elevated}`,'arena_admin=invalid'])for(const kind of ['report','pages']){const r=await fetch(base+'/api/search-console/'+kind,{headers:{cookie},redirect:'manual'});assert.equal(r.status,401);assert.equal(r.headers.get('cache-control'),'private, no-store');}
  const r=await fetch(base+'/api/search-console/report',{headers:{cookie:'arena_admin=ga4-admin'}});assert.equal(r.status,503);assert.deepEqual(await r.json(),{code:'setup'});
  const page=await fetch(base+'/admin/search-console',{headers:{cookie:'arena_admin=ga4-admin'}});assert.equal(page.status,200);assert.match(await page.text(),/search-report/);
  db.prepare('UPDATE sessions SET expires_at=1 WHERE token_hash=?').run(digest('ga4-admin'));assert.equal((await fetch(base+'/api/search-console/realtime',{headers:{cookie:'arena_admin=ga4-admin'}})).status,401);
 }finally{child.kill('SIGTERM');await new Promise(resolve=>child.once('exit',resolve));db.close();rmSync(dir,{recursive:true,force:true});}
});
