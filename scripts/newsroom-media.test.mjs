import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import https from 'node:https';
import {mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-newsroom-media-'));process.env.DATA_DIR=dir;
const {db,one}=await import('../src/lib/db.mjs');
const {publicAddress,checkedUrl,safeLookup,fetchRemoteImage,RemoteImageError}=await import('../src/lib/remote-image.mjs');
const {POST}=await import('../src/pages/api/newsroom/media.ts');
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});

const PNG=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82]);
// Minimal stand-in for https.request: routes by URL, never opens a socket.
function fakeRequest(routes,seen=[]){
 return (url,options,callback)=>{
  const req=new EventEmitter();let destroyed=false;
  req.destroy=()=>{destroyed=true;};
  req.end=()=>queueMicrotask(()=>{
   seen.push({url:String(url),options});
   const route=routes[String(url)];
   if(!route)return req.emit('error',new Error('ECONNREFUSED'));
   const res=new EventEmitter();res.statusCode=route.status??200;res.headers=route.headers??{};res.resume=()=>{};
   callback(res);
   for(const chunk of route.chunks??[route.body??PNG]){if(destroyed)return;res.emit('data',Buffer.from(chunk));}
   if(!destroyed)res.emit('end');
  });
  return req;
 };
}

test('only public addresses are reachable, including IPv4-mapped IPv6',()=>{
 for(const address of ['8.8.8.8','151.101.1.1','2606:4700::1111'])assert.equal(publicAddress(address),true,address);
 for(const address of ['127.0.0.1','10.1.2.3','172.20.0.1','192.168.1.1','169.254.169.254','100.64.0.1','0.0.0.0','::1','fe80::1','fd00::1','::ffff:127.0.0.1','::ffff:10.0.0.1','::ffff:7f00:1','0:0:0:0:0:ffff:a9fe:a9fe','not-an-ip'])
  assert.equal(publicAddress(address),false,address);
});

test('URLs must be standard HTTPS without credentials or private literals',()=>{
 assert.equal(checkedUrl('https://cdn.example.com/a.png#x').href,'https://cdn.example.com/a.png');
 for(const url of ['http://cdn.example.com/a.png','https://user:pw@cdn.example.com/a.png','https://cdn.example.com:8443/a.png','ftp://x/a.png','not a url',
  'https://localhost/a.png','https://127.0.0.1/a.png','https://[::1]/a.png','https://169.254.169.254/latest/meta-data','https://printer.local/a.png'])
  assert.throws(()=>checkedUrl(url),RemoteImageError,url);
});

test('the socket lookup refuses hosts that resolve to any private address',async()=>{
 const resolver=addresses=>(host,options,callback)=>callback(null,addresses);
 const run=(addresses,options={})=>new Promise(resolve=>safeLookup(resolver(addresses))('h.example',options,(...result)=>resolve(result)));
 assert.deepEqual(await run([{address:'8.8.8.8',family:4}]),[null,'8.8.8.8',4]);
 assert.deepEqual((await run([{address:'8.8.8.8',family:4}],{all:true}))[1],[{address:'8.8.8.8',family:4}]);
 assert.equal((await run([{address:'8.8.8.8',family:4},{address:'10.0.0.5',family:4}]))[0].code,'blocked_address');
 assert.equal((await run([]))[0].code,'blocked_address');
 // Real https.request: the private answer is refused at connect time, before any TLS or HTTP.
 await assert.rejects(fetchRemoteImage('https://internal.example/a.png',{maxBytes:1024,timeoutMs:2000,lookup:safeLookup(resolver([{address:'10.0.0.5',family:4}]))}),
  error=>error instanceof RemoteImageError&&error.code==='blocked_address');
});

test('redirects are re-validated, bounded and size limits stop the download',async()=>{
 const seen=[];
 const request=fakeRequest({
  'https://cdn.example.com/a.png':{status:302,headers:{location:'/b.png'}},
  'https://cdn.example.com/b.png':{body:PNG},
  'https://cdn.example.com/to-private':{status:301,headers:{location:'https://127.0.0.1/x.png'}},
  'https://cdn.example.com/to-http':{status:301,headers:{location:'http://cdn.example.com/b.png'}},
  'https://cdn.example.com/loop':{status:302,headers:{location:'/loop'}},
  'https://cdn.example.com/big':{headers:{'content-length':'5000'}},
  'https://cdn.example.com/stream':{chunks:[Buffer.alloc(600),Buffer.alloc(600)]},
  'https://cdn.example.com/missing':{status:404},
 },seen);
 const fetch=(url,options={})=>fetchRemoteImage(url,{maxBytes:1024,request,...options});
 const result=await fetch('https://cdn.example.com/a.png');
 assert.deepEqual(result,{bytes:PNG,url:'https://cdn.example.com/b.png'});
 assert.ok(seen.every(entry=>typeof entry.options.lookup==='function'&&entry.options.agent===false));
 for(const [url,code] of [['to-private','blocked_address'],['to-http','invalid_url'],['loop','too_many_redirects'],['big','too_large'],['stream','too_large'],['missing','fetch_failed']])
  await assert.rejects(fetch('https://cdn.example.com/'+url),error=>error.code===code,url);
});

test('the endpoint imports one image into the library with CSRF, dedup and no content changes',async t=>{
 const envKeys=['CLOUDINARY_CLOUD_NAME','CLOUDINARY_API_KEY','CLOUDINARY_API_SECRET'],before=envKeys.map(k=>process.env[k]);
 Object.assign(process.env,{CLOUDINARY_CLOUD_NAME:'dr0lghkx2',CLOUDINARY_API_KEY:'key',CLOUDINARY_API_SECRET:'secret'});
 t.after(()=>envKeys.forEach((k,i)=>{if(before[i]===undefined)delete process.env[k];else process.env[k]=before[i];}));
 const cloud='https://res.cloudinary.com/dr0lghkx2/image/upload/v1/arenaturka/astro/imported.png';let uploads=0;
 t.mock.method(globalThis,'fetch',async(_url,opts)=>{uploads++;return Response.json({secure_url:cloud,public_id:opts.body.get('public_id')});});
 t.mock.method(https,'request',fakeRequest({'https://cdn.example.com/cover.png':{body:PNG},'https://cdn.example.com/page.html':{body:Buffer.from('<html>')}}));
 const admin={csrf:'valid',username:'Newsroom'};
 const call=async(fields,{who=admin,type='application/json'}={})=>{
  const response=await POST({request:new Request('https://arenaturka.com/api/newsroom/media',{method:'POST',headers:{'Content-Type':type},body:JSON.stringify(fields)}),locals:{admin:who}});
  return {status:response.status,body:await response.json(),cache:response.headers.get('Cache-Control')};
 };
 const base={csrf:'valid',source_url:'https://cdn.example.com/cover.png',alt:'Resmi kapak görseli'};
 const posts=()=>one('SELECT count(*) n FROM posts').n,media=()=>one('SELECT count(*) n FROM media').n;
 const startPosts=posts(),startMedia=media();
 assert.equal((await call(base,{who:null})).status,401);
 assert.equal((await call({...base,csrf:'wrong'})).status,403);
 assert.equal((await call(base,{type:'text/plain'})).status,415);
 assert.equal((await call({...base,status:'published'})).body.code,'invalid');
 assert.equal((await call({...base,alt:''})).status,400);
 assert.equal((await call({...base,source_url:'https://127.0.0.1/a.png'})).body.code,'blocked_address');
 const notImage=await call({...base,source_url:'https://cdn.example.com/page.html'});
 assert.equal(notImage.status,400);assert.equal(notImage.body.code,'not_image');
 assert.equal(uploads,0);assert.equal(media(),startMedia);
 const created=await call(base);
 assert.equal(created.status,201);assert.equal(created.body.ok,true);assert.equal(created.body.existing,false);assert.equal(created.cache,'private, no-store');
 assert.equal(created.body.item.url,cloud);assert.equal(created.body.item.alt,'Resmi kapak görseli');
 assert.equal(media(),startMedia+1);assert.ok(existsSync(join(dir,'media',created.body.item.name)),'local recovery copy');
 const again=await call(base);
 assert.equal(again.status,200);assert.equal(again.body.existing,true);assert.equal(again.body.item.id,created.body.item.id);
 assert.equal(uploads,1);assert.equal(media(),startMedia+1);assert.equal(posts(),startPosts);
});
