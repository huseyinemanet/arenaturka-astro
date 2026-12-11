import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-likes-'));process.env.DATA_DIR=dir;
const {db,run,one}=await import('../src/lib/db.mjs');
const {GET,POST}=await import('../src/pages/api/post-likes/[id].ts');
const {likeVisitorHash,mergeGuestLikes,likeState,LIKE_COOKIE}=await import('../src/lib/post-likes.mjs');
const {createMemberSession}=await import('../src/lib/member-auth.mjs');
const {writeDatabase}=await import('../src/lib/db-write.mjs');
run("INSERT INTO members(id,login,display_name,registered_at,source_active) VALUES(1,'reader','Reader',1,1),(2,'other','Other',1,1)");
run("INSERT INTO categories VALUES(1,'Test','','test')");
for(let id=1;id<=3;id++)run('INSERT INTO posts(id,title,slug,content,category_id,author_id,created_at,updated_at,status) VALUES(?,?,?,?,1,1,1,1,?)',id,'Test','test-'+id,'Body',id===3?'draft':'published');
const origin='https://arenaturka.com';
function jar(){const values=new Map<string,string>();return {get:(key:string)=>values.has(key)?{value:values.get(key)}:undefined,set:(key:string,value:string)=>values.set(key,value),delete:(key:string)=>values.delete(key)};}
const get=async(cookies:any,id=1)=>{const response=GET({params:{id:String(id)},cookies,url:new URL(origin)} as any);return {response,data:await response.json()};};
const send=(cookies:any,input:any,id=1,headers:any={})=>POST({params:{id:String(id)},cookies,url:new URL(origin),request:new Request(origin+'/api/post-likes/'+id,{method:'POST',headers:{origin,'content-type':'application/json','x-real-ip':'test',...headers},body:JSON.stringify(input)})} as any);
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
test('guest like persists across reads, retries are idempotent and unlike is reversible',async()=>{
 const cookies=jar(),{data,response}=await get(cookies);assert.equal(response.headers.get('cache-control'),'private, no-store');assert.equal(data.liked,false);
 for(let n=0;n<2;n++){const res=await send(cookies,{liked:true,csrf:data.csrf});assert.equal(res.status,200);assert.equal((await res.json()).count,1);}
 assert.equal((await get(cookies)).data.liked,true);assert.equal((await get(jar())).data.liked,false);
 const res=await send(cookies,{liked:false,csrf:data.csrf});assert.equal((await res.json()).count,0);
});
test('member session merges all guest likes atomically, deduplicates and retires guest identity',async()=>{
 const cookies=jar();for(const id of [1,2]){const {data}=await get(cookies,id);await send(cookies,{liked:true,csrf:data.csrf},id);}
 const old=jar();old.set(LIKE_COOKIE,cookies.get(LIKE_COOKIE)!.value!);const stale=(await get(old)).data;
 const session=await writeDatabase(()=>createMemberSession(1));cookies.set('arena_member',session);
 let member=(await get(cookies)).data;await send(cookies,{liked:true,csrf:member.csrf});assert.equal((await get(cookies)).data.count,2);
 const merged=await writeDatabase(()=>createMemberSession(1,undefined,{visitorHash:likeVisitorHash(cookies)}));cookies.set('arena_member',merged);
 assert.equal((await get(cookies)).data.count,1);assert.equal((await get(cookies,2)).data.liked,true);
 assert.equal((await send(old,{liked:true,csrf:stale.csrf})).status,403);
 const otherDevice=jar();otherDevice.set('arena_member',await writeDatabase(()=>createMemberSession(1)));assert.equal((await get(otherDevice,2)).data.liked,true);
 const second=jar();second.set('arena_member',await writeDatabase(()=>createMemberSession(2,undefined,{visitorHash:likeVisitorHash(old)})));assert.equal((await get(second)).data.liked,false);
 assert.equal((await get(old)).data.liked,false);assert.notEqual(old.get(LIKE_COOKIE)?.value,cookies.get(LIKE_COOKIE)?.value);
});
test('CSRF, foreign origins, invalid input, missing and unpublished posts are denied',async()=>{
 const cookies=jar(),{data}=await get(cookies);
 assert.equal((await send(cookies,{liked:true,csrf:'a'.repeat(64)})).status,403);
 assert.equal((await send(cookies,{liked:true,csrf:data.csrf},1,{origin:'https://evil.test'})).status,403);
 assert.equal((await send(cookies,{liked:'true',csrf:data.csrf})).status,400);
 assert.equal((await send(cookies,{liked:true,csrf:data.csrf,padding:'a'.repeat(2000)})).status,400);
 for(const id of [3,999]){assert.equal((await get(cookies,id)).response.status,404);assert.equal((await send(cookies,{liked:true,csrf:data.csrf},id)).status,404);}
});
test('revoked membership does not fall through to guest identity and merge rollback preserves guest likes',async()=>{
 const cookies=jar(),{data}=await get(cookies);await send(cookies,{liked:true,csrf:data.csrf},2);
 const visitor=likeVisitorHash(cookies)!;
 await assert.rejects(writeDatabase(()=>{mergeGuestLikes(visitor,1);throw new Error('rollback');}));assert.equal(likeState(2,'visitor:'+visitor)?.liked,1);
 cookies.set('arena_member',await writeDatabase(()=>createMemberSession(2)));const member=(await get(cookies)).data;run('DELETE FROM member_sessions WHERE member_id=2');
 assert.equal((await send(cookies,{liked:true,csrf:member.csrf})).status,403);
});
test('rate limits survive requests and prevent cookie rotation bypass on the same IP',async()=>{
 run('DELETE FROM post_like_limits');
 const cookies=jar(),{data}=await get(cookies);
 for(let n=0;n<60;n++)assert.equal((await send(cookies,{liked:true,csrf:data.csrf})).status,200);
 assert.equal((await send(cookies,{liked:true,csrf:data.csrf})).status,429);
 const second=jar(),next=(await get(second)).data;
 for(let n=0;n<60;n++)assert.equal((await send(second,{liked:true,csrf:next.csrf})).status,200);
 const third=jar(),thirdState=(await get(third)).data;assert.equal((await send(third,{liked:true,csrf:thirdState.csrf})).status,429);
 assert.ok(one('SELECT count(*) n FROM post_like_limits')?.n);
});
