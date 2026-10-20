import type {PostRow} from '../src/lib/db-types';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-media-picker-'));process.env.DATA_DIR=dir;
const {db,run}=await import('../src/lib/db.mjs');
const {GET}=await import('../src/pages/api/media.ts');
const url='https://res.cloudinary.com/dr0lghkx2/image/upload/v123/arenaturka/test.png';
for(let id=1;id<=35;id++)run('INSERT INTO media(id,filename,sha256,mime,size,created_at,alt,cloudinary_url) VALUES(?,?,?,?,?,?,?,?)',id,String(id)+'.png','hash'+id,'image/png',100,1,id===1?'Özel arama':'Arşiv görseli',url);
const get=(query='',admin=true)=>GET({url:new URL('https://arenaturka.com/api/media'+query),locals:{admin:admin?{}:null}});
test('Media selection requires admin and returns bounded private pages without storage credentials',async()=>{
 assert.equal(get('',false).status,401);
 const response=get();assert.equal(response.headers.get('Cache-Control'),'private, no-store');
 const data=await response.json();assert.equal(data.total,35);assert.equal(data.items.length,32);assert.equal(data.items[0].id,35);assert.equal(data.pages,2);
 assert.deepEqual(Object.keys(data.items[0]).sort(),['alt','caption','id','name','thumbnail','title','url']);assert.equal(data.items[0].url,url);assert.match(data.items[0].thumbnail,/w_320/);
 assert.equal((await get('?page=2').json()).items.length,3);assert.equal((await get('?page=-5').json()).page,1);
 assert.equal((await get('?q='+encodeURIComponent('Özel')).json()).items[0].id,1);
 assert.equal((await get('?q='+encodeURIComponent("' OR 1=1 --")).json()).total,0);
});
test('Selected library URLs and image alt text persist through post saving',async()=>{
 const {POST}=await import('../src/pages/api/manage.ts');
 run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'test','Test',1)");run("INSERT INTO categories VALUES(1,'Test','','test')");
 const form=new FormData();for(const [key,value] of Object.entries({csrf:'valid',action:'save-post',title:'Picker draft',content:'<p>Before<img src="'+url+'" alt="Selected cover">After</p>',cover:url,category_id:'1',author_id:'1',status:'draft'}))form.set(key,value);
 const response=await POST({request:new Request('https://arenaturka.com/api/manage',{method:'POST',body:form}),locals:{admin:{admin_id:1,username:'fixture',token_hash:'fixture',expires_at:4102444800,csrf:'valid'}},redirect:(path,status)=>new Response(null,{status,headers:{Location:path}})});
 assert.equal(response.status,303);const row=(db.prepare('SELECT * FROM posts').get() as PostRow);assert.equal(row.cover,url);assert.match(row.content,/alt="Selected cover"/);assert.equal(row.status,'draft');
});
test('Picker uploads use CSRF, return a selectable Cloudinary item, deduplicate and preserve the media page redirect',async t=>{
 const {POST}=await import('../src/pages/api/manage.ts');
 const envKeys=['CLOUDINARY_CLOUD_NAME','CLOUDINARY_API_KEY','CLOUDINARY_API_SECRET'],before=envKeys.map(k=>process.env[k]);
 Object.assign(process.env,{CLOUDINARY_CLOUD_NAME:'dr0lghkx2',CLOUDINARY_API_KEY:'key',CLOUDINARY_API_SECRET:'secret'});
 t.after(()=>envKeys.forEach((k,i)=>{if(before[i]===undefined)delete process.env[k];else process.env[k]=before[i];}));
 let calls=0,fail=false;
 t.mock.method(globalThis,'fetch',async (_url,opts)=>{calls++;return fail?new Response('',{status:503}):Response.json({secure_url:url,public_id:opts.body.get('public_id')});});
 const bytes=Buffer.from([137,80,78,71,13,10,26,10,1,2,3]);
 const send=(csrf='valid',data=bytes,json=true)=>{
  const form=new FormData();form.set('csrf',csrf);form.set('action','upload-media');form.set('alt','Yeni yükleme');form.set('file',new Blob([data],{type:'image/png'}),'test.png');
  return POST({request:new Request('https://arenaturka.com/api/manage',{method:'POST',body:form,headers:json?{Accept:'application/json'}:{}}),locals:{admin:{admin_id:1,username:'fixture',token_hash:'fixture',expires_at:4102444800,csrf:'valid'}},redirect:(path,status)=>new Response(null,{status,headers:{Location:path}})});
 };
 assert.equal((await send('wrong')).status,403);assert.equal(calls,0);
 const invalid=await send('valid',Buffer.from('not an image'));assert.equal(invalid.status,400);assert((await invalid.json()).error);
 const initial=(db.prepare('SELECT COUNT(*) n FROM media').get() as {n:number}).n;
 fail=true;const failed=await send();assert.equal(failed.status,502);assert((await failed.json()).error);assert.equal((db.prepare('SELECT COUNT(*) n FROM media').get() as {n:number}).n,initial);
 fail=false;const uploaded=await send();assert.equal(uploaded.status,201);const item=(await uploaded.json()).item;assert.equal(item.url,url);assert.equal(item.alt,'Yeni yükleme');assert(item.thumbnail);assert(item.id);assert.equal((db.prepare('SELECT COUNT(*) n FROM media').get() as {n:number}).n,initial+1);
 const duplicate=await send();assert.equal(duplicate.status,200);assert.equal((await duplicate.json()).item.id,item.id);assert.equal(calls,2);
 const legacy=await send('valid',bytes,false);assert.equal(legacy.status,303);assert.equal(legacy.headers.get('Location'),'/admin/medya?yuklendi=1');assert.equal(calls,2);
});
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
