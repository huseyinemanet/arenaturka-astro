import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-form-policy-'));process.env.DATA_DIR=dir;
const {loadMemberEntry}=await import('../src/lib/member-entry-page.mjs');
const {db,run}=await import('../src/lib/db.mjs');
const {createMemberSession,readMemberSession}=await import('../src/lib/member-auth.mjs');
const {submitMemberAccount}=await import('../src/lib/member-account.mjs');
test('Auth responses hide token URLs without suppressing same-origin form Origin',async()=>{
 for(const mode of ['login','register','forgot','reset','verify']){
  const url=new URL('https://arenaturka.com/'+mode+'?token=synthetic-token');
  const context={request:new Request(url),url,cookies:{get:()=>({value:'a'.repeat(64)})},locals:{},response:{headers:new Headers()}};
  await loadMemberEntry(context,mode);
  assert.equal(context.response.headers.get('Referrer-Policy'),'strict-origin');
  assert.equal(context.response.headers.get('Cache-Control'),'private, no-store');
 }
 // The two protected SSR pages own their response headers independently.
 for(const name of ['hesabim.astro','hesabim/onay.astro'])assert.match(readFileSync(new URL('../src/pages/'+name,import.meta.url),'utf8'),/headers\.set\('Referrer-Policy','strict-origin'\)/);
});
test('Null, missing, foreign and forged source still fail; valid source with CSRF revokes only other sessions',async()=>{
 run("INSERT INTO members(id,login,display_name,email,registered_at) VALUES(1,'fixture','Fixture','fixture@example.test',1)");
 const raw=createMemberSession(1),other=createMemberSession(1),member=readMemberSession(raw),url=new URL('https://arenaturka.com/hesabim');
 function context(origin){return {url,locals:{member},request:new Request(url,{method:'POST',headers:origin===undefined?{}:{Origin:origin}})};}
 const f=new FormData();f.set('action','revoke-others');f.set('csrf',member.csrf);
 for(const origin of [undefined,'null','https://evil.example','https://arenaturka.com.evil.example'])assert.equal((await submitMemberAccount(context(origin),f)).status,403);
 assert(readMemberSession(other));f.set('csrf','invalid');assert.equal((await submitMemberAccount(context(url.origin),f)).status,403);assert(readMemberSession(other));
 f.set('csrf',member.csrf);assert.equal((await submitMemberAccount(context(url.origin),f)).status,303);assert(readMemberSession(raw));assert.equal(readMemberSession(other),undefined);
});
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
