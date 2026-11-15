import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-newsroom-token-'));process.env.DATA_DIR=dir;
const {db,one}=await import('../src/lib/db.mjs');
const tokens=await import('../src/lib/newsroom-token.mjs');
const endpoint=await import('../src/pages/api/newsroom/token.ts');
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});

const bearer=value=>'Bearer '+value;
const human={admin_id:1,username:'Editor',token_hash:'h',expires_at:4102444800,csrf:'human-csrf'};
const call=async(method,body,who=human)=>{
 const request=new Request('https://arenaturka.com/api/newsroom/token',{method,headers:{'Content-Type':'application/json'},body:method==='GET'?undefined:JSON.stringify(body)});
 const response=await endpoint[method]({request,locals:{admin:who}});
 return {status:response.status,body:await response.json()};
};

test('a token is created once, stored only as a digest, and recognised by format and expiry',async()=>{
 assert.deepEqual(tokens.newsroomTokenStatus(),{exists:false});
 const now=1_800_000_000,created=await tokens.createNewsroomToken(now,30);
 assert.match(created.token,/^arn_[0-9a-f]{64}$/);assert.equal(created.expires_at,now+30*86400);
 assert.ok(!one('SELECT value FROM settings WHERE key=?','newsroom_token').value.includes(created.token),'raw token is never stored');
 const principal=tokens.newsroomPrincipal(bearer(created.token),now+10);
 assert.equal(principal.auth_kind,'newsroom');assert.equal(principal.username,'Newsroom');assert.match(principal.csrf,/^[0-9a-f]{64}$/);
 assert.equal(tokens.newsroomPrincipal(bearer(created.token),now+10).csrf,principal.csrf,'derived CSRF is stable');
 for(const header of [null,'','Bearer','Basic '+created.token,bearer('arn_'+'0'.repeat(64)),bearer(created.token.slice(0,-1)),bearer(created.token.toUpperCase()),'Bearer  '+created.token,bearer(created.token+' x')])
  assert.equal(tokens.newsroomPrincipal(header,now+10),null,String(header));
 assert.equal(tokens.newsroomPrincipal(bearer(created.token),now+30*86400),null,'expired');
 assert.equal(tokens.newsroomTokenValid(principal.token_hash,now+10),true);
 const rotated=await tokens.createNewsroomToken(now+20);
 assert.equal(tokens.newsroomPrincipal(bearer(created.token),now+30),null,'creating a new token retires the old one');
 assert.ok(tokens.newsroomPrincipal(bearer(rotated.token),now+30));
 await tokens.revokeNewsroomToken();
 assert.equal(tokens.newsroomPrincipal(bearer(rotated.token),now+30),null);assert.equal(tokens.newsroomTokenValid(principal.token_hash,now+10),false);
 assert.deepEqual(tokens.newsroomTokenStatus(),{exists:false});
});

test('the token reaches only its listed routes and methods',()=>{
 const allowed=[['/api/newsroom/drafts','GET'],['/api/newsroom/drafts','POST'],['/api/newsroom/media','POST'],['/api/tags','GET'],['/api/albums','GET']];
 for(const [path,method] of allowed)assert.equal(tokens.newsroomTokenAllows(path,method),true,path+method);
 for(const [path,method] of [['/api/newsroom/media','GET'],['/api/tags','POST'],['/api/albums','DELETE'],['/api/newsroom/token','GET'],['/api/newsroom/token','POST'],
  ['/api/manage','POST'],['/api/media','GET'],['/api/albums/1','GET'],['/admin','GET'],['/api/newsroom/drafts/','POST'],['/constructor','GET'],['/__proto__','GET']])
  assert.equal(tokens.newsroomTokenAllows(path,method),false,path+method);
});

test('the token endpoint is administrator-only, CSRF-protected and closed to the token itself',async()=>{
 assert.equal((await call('GET',null,null)).status,401);
 const principal={auth_kind:'newsroom',token_hash:'x',csrf:'c',expires_at:4102444800,username:'Newsroom'};
 assert.equal((await call('GET',null,principal)).status,401);
 assert.equal((await call('POST',{csrf:'c',action:'create'},principal)).status,401);
 assert.equal((await call('POST',{csrf:'wrong',action:'create'})).status,403);
 assert.equal((await call('POST',{csrf:'human-csrf',action:'delete'})).status,400);
 const status=await call('GET');assert.equal(status.body.exists,false);assert.equal(status.body.csrf,'human-csrf');
 const created=await call('POST',{csrf:'human-csrf',action:'create'});
 assert.equal(created.status,201);assert.match(created.body.token,/^arn_[0-9a-f]{64}$/);
 const after=await call('GET');assert.equal(after.body.exists,true);assert.ok(!JSON.stringify(after.body).includes(created.body.token));
 assert.ok(tokens.newsroomPrincipal(bearer(created.body.token)));
 assert.equal((await call('POST',{csrf:'human-csrf',action:'revoke'})).body.revoked,true);
 assert.equal(tokens.newsroomPrincipal(bearer(created.body.token)),null);
});
