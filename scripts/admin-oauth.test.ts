import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {OAuth2Client} from 'google-auth-library';
const directory=mkdtempSync(join(tmpdir(),'arena-admin-oauth-'));process.env.DATA_DIR=directory;
process.env.GOOGLE_OAUTH_CLIENT_ID='synthetic';process.env.GOOGLE_OAUTH_CLIENT_SECRET='synthetic';
const {db,run,one}=await import('../src/lib/db.mjs');
const {createMemberSession,readMemberSession,memberAdminSession,beginAdminGoogle}=await import('../src/lib/member-auth.mjs');
const {GET}=await import('../src/pages/auth/google/callback.ts');
let sequence=0;
function fixture(){
 const id=++sequence;run("INSERT INTO members(id,login,display_name,email,registered_at,role,source_active) VALUES(?,?,?, ?,1,'admin',1)",id,'oauth'+id,'OAuth','oauth'+id+'@gmail.com');
 run('INSERT INTO google_accounts VALUES(?,?,1)','subject'+id,id);
 const raw=createMemberSession(id),member=readMemberSession(raw),flow=beginAdminGoogle(member),state=new URL(flow.url).searchParams.get('state');
 const values=new Map([['arena_member',raw],['arena_oauth',flow.browser]]);
 const url=new URL('https://arenaturka.com/auth/google/callback?code=synthetic&state='+state);
 const context={url,request:new Request(url),cookies:{get:(key:string)=>values.has(key)?{value:values.get(key)}:undefined,delete:(key:string)=>values.delete(key),set:(key:string,value:string)=>values.set(key,value)},redirect:(location:string,status:number)=>new Response(null,{status,headers:{location}})};
 return {id,raw,member,context,values};
}
test('Google elevation grants only the original session and linked subject; other accounts and replaced sessions fail closed',async t=>{
 let subject='',iat=Math.floor(Date.now()/1000);
 let nonce='';
 t.mock.method(OAuth2Client.prototype,'getToken',async()=>({tokens:{id_token:'synthetic'}}));
 t.mock.method(OAuth2Client.prototype,'verifyIdToken',async()=>({getPayload:()=>({sub:subject,email:'synthetic@gmail.com',email_verified:true,iat,nonce})}));
 const success=fixture();nonce=String(one('SELECT nonce FROM oauth_states ORDER BY rowid DESC LIMIT 1').nonce);subject='subject'+success.id;
 assert.equal((await GET(success.context)).headers.get('location'),'/admin');
 assert(memberAdminSession(readMemberSession(success.raw)));assert.equal(success.values.get('arena_member'),success.raw);
 for(const failure of ['subject','session','old-token','logout','identity-change']){
  const a=fixture();nonce=String(one('SELECT nonce FROM oauth_states ORDER BY rowid DESC LIMIT 1').nonce);subject=failure==='subject'?'another-subject':'subject'+a.id;iat=failure==='old-token'?1:Math.floor(Date.now()/1000);
  if(failure==='session')a.values.set('arena_member',createMemberSession(a.id));
  if(failure==='logout')run('DELETE FROM member_sessions WHERE token_hash=?',a.member.token_hash);
  if(failure==='identity-change')run("UPDATE members SET display_name='Changed identity' WHERE id=?",a.id);
  assert.match((await GET(a.context)).headers.get('location')||'',/^\/admin\/dogrula\?hata=/);
  assert.equal(memberAdminSession(readMemberSession(a.raw)),null);
  if(failure==='logout')assert.equal(one('SELECT count(*) n FROM member_sessions WHERE member_id=?',a.id).n,0);
  if(failure==='identity-change')assert.equal(a.values.get('arena_member'),a.raw);
 }
});
test.after(()=>{db.close();rmSync(directory,{recursive:true,force:true});});
