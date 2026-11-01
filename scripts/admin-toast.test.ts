import test from 'node:test';
import assert from 'node:assert/strict';
import {withAdminResult} from '../src/lib/admin-result';
import {readAdminResult,adminFailure,navigateAdminResult} from '../src/lib/admin-actions';
import {notifyAdmin, subscribeAdminNotices, rememberAdminNotice, consumeAdminNotice} from '../src/lib/admin-toast';

function request(action:string, json=true) {
 const data=new FormData();data.set('action',action);
 return new Request('https://example.test/api/manage',{method:'POST',body:data,headers:json?{Accept:'application/json'}:{}});
}
test('Client rejects expired sessions and malformed responses, and explains timeout uncertainty',async()=>{
 const expired=new Response('login',{headers:{'content-type':'text/html'}});
 Object.defineProperty(expired,'redirected',{value:true});Object.defineProperty(expired,'url',{value:'https://example.test/admin/giris'});
 await assert.rejects(readAdminResult(expired),/Oturumun sona erdi/);
 await assert.rejects(readAdminResult(Response.json({saved:true})),/doğrulanamadı/);
 await assert.rejects(readAdminResult(new Response('{',{headers:{'content-type':'application/json'}})),/doğrulanamadı/);
 for(const payload of [null,[],42,'invalid'])await assert.rejects(readAdminResult(Response.json(payload)),/doğrulanamadı/);
 const elevation=new Response('verify',{headers:{'content-type':'text/html'}});
 Object.defineProperty(elevation,'redirected',{value:true});Object.defineProperty(elevation,'url',{value:'https://example.test/admin/dogrula'});
 await assert.rejects(readAdminResult(elevation),/Oturumun sona erdi/);
 await assert.rejects(readAdminResult(new Response('<!doctype html><html>error</html>',{status:500})),/geçerli bir işlem sonucu/);
 const failed=await readAdminResult(Response.json({ok:false,message:'Geçersiz alan',errors:{title:'Gerekli'}},{status:400}));
 assert.equal(failed.ok,false);assert.equal(failed.errors?.title,'Gerekli');
 assert.match(adminFailure(new DOMException('timeout','TimeoutError')),/gerçekleşip gerçekleşmediğini kontrol et/);
 assert.match(adminFailure(new TypeError('fetch failed')),/Sunucuya ulaşılamadı/);
});
test('Negotiated form results carry action-specific messages and preserve JSON media/editor fields',async()=>{
 const req=request('save-category');
 const result=await withAdminResult({request:req},async()=>new Response(null,{status:303,headers:{location:'/admin/kategoriler?kaydedildi=1'}}));
 assert.equal(result.status,200);assert.match(result.headers.get('content-type')!,/application\/json/);
 assert.deepEqual(await result.json(),{ok:true,message:'Kategori oluşturuldu.',location:'/admin/kategoriler?kaydedildi=1'});
 const media=await withAdminResult({request:request('upload-media')},async()=>Response.json({item:{id:42}},{status:201}));
 assert.deepEqual(await media.json(),{ok:true,message:'Görsel yüklendi.',item:{id:42},location:'/admin/medya'});
 const editor=await withAdminResult({request:request('save-post')},async()=>Response.json({saved:true,location:'/admin/duzenle/42?kaydedildi=1'}));
 assert.equal((await editor.json()).saved,true);
});
test('Plain errors keep their HTTP status and become negative JSON results',async()=>{
 const response=await withAdminResult({request:request('save-category')},async()=>new Response('Bu kategori zaten var',{status:409}));
 assert.equal(response.status,409);assert.deepEqual(await response.json(),{ok:false,message:'Bu kategori zaten var'});
});
test('Business failure is never upgraded to success and field errors survive',async()=>{
 const response=await withAdminResult({request:request('save-settings')},async()=>Response.json({ok:false,error:'Geçersiz ayar',errors:{site_title:'Gerekli'}}));
 const data=await response.json();assert.equal(data.ok,false);assert.equal(data.errors.site_title,'Gerekli');
});
test('Native HTML clients keep their redirect and error responses untouched',async()=>{
 const native=new Response(null,{status:303,headers:{location:'/admin'}});
 assert.equal(await withAdminResult({request:request('save-category',false)},async()=>native),native);
});
test('Deleted count reflects the server-confirmed result, including zero',async()=>{
 const result=await withAdminResult({request:request('delete-errors')},async()=>new Response(null,{status:303,headers:{location:'/admin/hata-kaydi?silindi=0'}}));
 assert.equal((await result.json()).message,'0 hata kaydı silindi.');
});
test('Notices queue before hydration, consume once, reject expired or unrelated redirects',()=>{
 const values=new Map<string,string>();
 const previousStorage=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage');
 const previousWindow=Object.getOwnPropertyDescriptor(globalThis,'window');
 Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{setItem:(k:string,v:string)=>values.set(k,v),getItem:(k:string)=>values.get(k),removeItem:(k:string)=>values.delete(k)}});
 Object.defineProperty(globalThis,'window',{configurable:true,value:{location:{origin:'https://example.test',pathname:'/admin/kategoriler'}}});
 const messages:string[]=[];
 notifyAdmin('Before hydration');const unsubscribe=subscribeAdminNotices(n=>messages.push(n.message));
 try {
  assert.deepEqual(messages,['Before hydration']);
  rememberAdminNotice({message:'Saved',tone:'success'},'/admin/kategoriler');consumeAdminNotice();consumeAdminNotice();
  assert.deepEqual(messages,['Before hydration','Saved']);
  rememberAdminNotice({message:'Wrong route',tone:'success'},'/admin/uyeler');consumeAdminNotice();assert.equal(messages.length,2);
  values.set('arena.admin.notice',JSON.stringify({message:'Old',tone:'success',location:'/admin/kategoriler',at:Date.now()-61000}));consumeAdminNotice();assert.equal(messages.length,2);
 } finally {
  unsubscribe();
  if(previousStorage)Object.defineProperty(globalThis,'sessionStorage',previousStorage);else delete (globalThis as any).sessionStorage;
  if(previousWindow)Object.defineProperty(globalThis,'window',previousWindow);else delete (globalThis as any).window;
 }
});

test('A successful same-page operation reloads stale row actions and retains its notice',()=>{
 const keys=['window','location','history','sessionStorage'] as const;
 const descriptors=keys.map(key=>Object.getOwnPropertyDescriptor(globalThis,key));
 const values=new Map<string,string>(),messages:string[]=[];
 const location={origin:'https://example.test',pathname:'/admin/sayfalar',search:'?sirala=order',reload:()=>{reloads++;},assign:()=>{throw new Error('Unexpected navigation');}};
 let reloads=0,replaced='';
 const unsubscribe=subscribeAdminNotices(notice=>messages.push(notice.message));
 try{
  Object.defineProperty(globalThis,'location',{configurable:true,value:location});
  Object.defineProperty(globalThis,'window',{configurable:true,value:{location}});
  Object.defineProperty(globalThis,'history',{configurable:true,value:{state:null,replaceState:(_state:unknown,_title:string,url:string)=>{replaced=url;}}});
  Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{setItem:(k:string,v:string)=>values.set(k,v),getItem:(k:string)=>values.get(k),removeItem:(k:string)=>values.delete(k)}});
  navigateAdminResult({ok:true,message:'Sıralama kaydedildi.',location:'https://example.test/admin/sayfalar?sirala=order#main'});
  assert.equal(reloads,1);assert.equal(replaced,'https://example.test/admin/sayfalar?sirala=order#main');
  assert.deepEqual(messages,[]);consumeAdminNotice();consumeAdminNotice();assert.deepEqual(messages,['Sıralama kaydedildi.']);
 }finally{
  unsubscribe();keys.forEach((key,index)=>{const descriptor=descriptors[index];if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete (globalThis as any)[key];});
 }
});

test('Empty or malformed JSON failures retain a usable private action result',async()=>{
 for(const body of ['{}','null','[]','{']){
  const response=await withAdminResult({request:request('save-category')},async()=>new Response(body,{status:503,headers:{'Content-Type':'application/json','Retry-After':'1'}}));
  assert.equal(response.status,503);assert.equal(response.headers.get('retry-after'),'1');assert.equal(response.headers.get('cache-control'),'private, no-store');
  const result=await response.json();assert.equal(result.ok,false);assert.equal(typeof result.message,'string');assert.ok(result.message.length);
 }
});
test('Invalid JSON success bodies and error-only results never report a completed save',async()=>{
 for(const body of ['null','[]','{']){
  const response=await withAdminResult({request:request('save-category')},async()=>new Response(body,{headers:{'Content-Type':'application/json'}}));
  assert.equal(response.status,502);assert.equal((await response.json()).ok,false);
 }
 const response=await withAdminResult({request:request('save-category')},async()=>Response.json({error:'Kaydedilemedi'}));
 assert.equal((await response.json()).ok,false);
});
