import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const data=mkdtempSync(join(tmpdir(),'arena-password-auth-'));process.env.DATA_DIR=data;
const {db,run,one}=await import('../src/lib/db.mjs');
const {POST}=await import('../src/pages/api/login');
const {hashPassword}=await import('../src/lib/core.mjs');
const {hashMemberPassword,submitMemberEntry}=await import('../src/lib/member-credentials.mjs');
const {passwordPool}=await import('../src/lib/password-pool.mjs');
const {digest}=await import('../src/lib/core.mjs');
const secret='synthetic password 123',pool=passwordPool();
const form=(values:Record<string,string>)=>{const f=new FormData();for(const [k,v] of Object.entries(values))f.set(k,v);return f;};
function context(path:string,values:Record<string,string>,signal?:AbortSignal,ip='192.0.2.40'){
 const url=new URL('https://arenaturka.com'+path),jar=new Map<string,string>([['arena_auth_form','csrf']]);
 return {url,request:new Request(url,{method:'POST',headers:{Origin:url.origin,'x-real-ip':ip},body:form(values),signal}),locals:{admin:null},cookies:{get:(key:string)=>jar.has(key)?{value:jar.get(key)}:undefined,set:(k:string,v:string)=>jar.set(k,v),delete:(key:string)=>jar.delete(key)},redirect:(location:string,status:number)=>new Response(null,{status,headers:{location}}),jar};
}
test('Simultaneous administrator attempts reserve the 8-attempt limit atomically',async()=>{
 const responses=await Promise.all(Array.from({length:24},()=>POST(context('/api/login',{username:'absent',password:secret}) as any)));
 assert.equal(responses.filter(r=>r.status===303).length,8);assert.equal(responses.filter(r=>r.status===429).length,16);
 assert.equal(one('SELECT attempts FROM login_attempts WHERE ip=?','192.0.2.40').attempts,8);
});
test('Cancelled admin/member logins cannot create a session or set an authentication cookie',async()=>{
 run('INSERT INTO admins(username,password_hash) VALUES(?,?)','fixture',await hashPassword(secret));
 run("INSERT INTO members(id,login,display_name,email,registered_at,source_active) VALUES(1,'fixture','Fixture','fixture@example.test',1,1)");
 run("INSERT INTO member_credentials VALUES(1,?,'fixture@example.test',1)",await hashMemberPassword(secret));
 const a=new AbortController(),admin=context('/api/login',{username:'fixture',password:secret},a.signal,'192.0.2.41');
 const pending=POST(admin as any);a.abort();assert.equal((await pending).status,499);assert(!admin.jar.has('arena_admin'));assert.equal(one('SELECT count(*) n FROM sessions').n,0);
 const b=new AbortController(),member=context('/giris',{action:'login',csrf:'csrf',email:'fixture@example.test',password:secret},b.signal,'192.0.2.42');
 const result=submitMemberEntry(member,form({action:'login',csrf:'csrf',email:'fixture@example.test',password:secret}));b.abort();assert.equal((await result).status,499);assert(!member.jar.has('arena_member'));assert.equal(one('SELECT count(*) n FROM member_sessions').n,0);
});
test('Both login paths and password reset share capacity; overload preserves reset capability and existing credentials',async()=>{
 const before=one('SELECT password_hash FROM member_credentials WHERE member_id=1').password_hash;
 run("INSERT INTO member_auth_tokens VALUES(?,'reset',1,'fixture@example.test','{}',?)",digest('a'.repeat(64)),Math.floor(Date.now()/1000)+600);
 // Pause this test's own computation child so capacity remains deterministic.
 process.kill(pool.status().pid,'SIGSTOP');
 const controllers=Array.from({length:9},()=>new AbortController());
 const jobs=controllers.map(c=>pool.run('verify-member',{password:secret},{signal:c.signal}).catch(()=>false));
 try{
  const admin=await POST(context('/api/login',{username:'fixture',password:secret},undefined,'192.0.2.43') as any);assert.equal(admin.status,503);assert.equal(admin.headers.get('Retry-After'),'1');
  for(const values of [{action:'login',csrf:'csrf',email:'fixture@example.test',password:secret},{action:'reset',csrf:'csrf',token:'a'.repeat(64),password:'replacement password 123'}]){
   const ctx=context('/giris',values,undefined,'192.0.2.44');assert.equal((await submitMemberEntry(ctx,form(values))).status,503);assert(!ctx.jar.has('arena_member'));
  }
  assert.equal(one('SELECT password_hash FROM member_credentials WHERE member_id=1').password_hash,before);assert(one('SELECT token_hash FROM member_auth_tokens WHERE token_hash=?',digest('a'.repeat(64))));
 }finally{for(const c of controllers)c.abort();await Promise.all(jobs);}
 const member=context('/giris',{action:'login',csrf:'csrf',email:'fixture@example.test',password:secret},undefined,'192.0.2.45');
 assert.equal((await submitMemberEntry(member,form({action:'login',csrf:'csrf',email:'fixture@example.test',password:secret}))).status,303);assert(member.jar.has('arena_member'));
});
test.after(()=>{pool.close();db.close();rmSync(data,{recursive:true,force:true});});
test('A credential flow expiring behind a database writer cannot create a session after the lock is released',async()=>{
 const {spawn}=await import('node:child_process');
 run('DELETE FROM login_attempts');run('DELETE FROM member_auth_limits');run('DELETE FROM member_sessions');
 const locker=spawn(process.execPath,['--input-type=module','-e',`import {DatabaseSync} from 'node:sqlite';const db=new DatabaseSync(${JSON.stringify(join(data,'arena.sqlite'))});db.exec('PRAGMA busy_timeout=5000');process.on('message',()=>{db.exec('BEGIN IMMEDIATE');process.send({locked:true});setTimeout(()=>{db.exec('COMMIT');db.close();process.exit()},3200)});process.send({ready:true});`],{stdio:['ignore','ignore','pipe','ipc']});
 let diagnostic='';locker.stderr?.on('data',chunk=>{diagnostic=(diagnostic+String(chunk)).slice(-2000);});
 const nextMessage=()=>new Promise((resolve,reject)=>{
  const cleanup=()=>{clearTimeout(timer);locker.off('message',message);locker.off('exit',exited);locker.off('error',failed);};
  const message=(value:unknown)=>{cleanup();resolve(value);};
  const exited=(code:number|null)=>{cleanup();reject(new Error('Isolated lock helper exited: '+code+' '+diagnostic));};
  const failed=(error:Error)=>{cleanup();reject(error);};
  const timer=setTimeout(()=>{cleanup();reject(new Error('Isolated lock helper did not respond: '+diagnostic));},10000);
  if(locker.exitCode!==null){exited(locker.exitCode);return;}
  locker.once('message',message);locker.once('exit',exited);locker.once('error',failed);
 });
 try{
  await nextMessage();
  process.kill(pool.status().pid,'SIGSTOP');
  const controller=new AbortController(),ctx=context('/giris',{action:'login',csrf:'csrf',email:'fixture@example.test',password:secret},controller.signal,'192.0.2.46');
  const pending=submitMemberEntry(ctx,form({action:'login',csrf:'csrf',email:'fixture@example.test',password:secret}));
  const locked=nextMessage();locker.send({lock:true});await locked;
  process.kill(pool.status().pid,'SIGCONT');
  assert.equal((await pending).status,503);assert(!ctx.jar.has('arena_member'));assert.equal(one('SELECT count(*) n FROM member_sessions').n,0);
 }finally{locker.kill('SIGKILL');}
});
