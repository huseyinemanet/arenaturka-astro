import test from 'node:test';
import assert from 'node:assert/strict';
import {initUnsavedNavigation} from '../src/lib/unsaved-navigation';
import {ADMIN_CONFIRM_EVENT} from '../src/lib/admin-confirm';

test('Navigation cancellation, repeated attempts, traversal and approved unload',async()=>{
 const previous={window:globalThis.window,document:globalThis.document,location:globalThis.location};
 const navigation=Object.assign(new EventTarget(),{traverseTo:(key:string)=>{visited=key;}});
 const win=Object.assign(new EventTarget(),{navigation});
 const doc=new EventTarget();let visited='',dirty=true,leaving=false,request:any;
 Object.assign(globalThis,{window:win,document:doc,location:{href:'https://arenaturka.com/admin/sayfalar/yeni',assign:(url:string)=>{visited=url;},replace:(url:string)=>{visited=url;}}});
 doc.addEventListener(ADMIN_CONFIRM_EVENT,event=>{request=(event as CustomEvent).detail;request.claim();});
 const navigate=(type='push')=>{const event=Object.assign(new Event('navigate',{cancelable:true}),{navigationType:type,hashChange:false,downloadRequest:null,formData:null,destination:{url:'https://arenaturka.com/admin/sayfalar',key:'previous-page'}});navigation.dispatchEvent(event);return event;};
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 try{
  initUnsavedNavigation({isDirty:()=>dirty,isLeaving:()=>leaving,allowLeave:()=>{leaving=true;}});
  dirty=false;assert.equal(navigate().defaultPrevented,false);dirty=true;
  assert.equal(navigate('reload').defaultPrevented,false);
  assert.equal(navigate().defaultPrevented,true);assert.equal(request.cancelLabel,'Sayfada kal');
  const first=request;assert.equal(navigate().defaultPrevented,true);assert.equal(first,request);
  request.resolve(false);await tick();assert.equal(visited,'');assert.equal(leaving,false);
  const unload=new Event('beforeunload',{cancelable:true});win.dispatchEvent(unload);assert.equal(unload.defaultPrevented,true);
  assert.equal(navigate('traverse').defaultPrevented,true);request.resolve(true);await tick();assert.equal(visited,'previous-page');assert.equal(leaving,true);
  const approved=new Event('beforeunload',{cancelable:true});win.dispatchEvent(approved);assert.equal(approved.defaultPrevented,false);
 }finally{Object.assign(globalThis,previous);}
});

test('Link guard cancels safely, skips new tabs and resets after history restore',async()=>{
 const previous={window:globalThis.window,document:globalThis.document,location:globalThis.location,Element:globalThis.Element};
 const win=new EventTarget(),doc=new EventTarget();let visited='',dirty=true,request:any;
 const link={href:'https://arenaturka.com/admin/medya',target:'',hasAttribute:()=>false};
 class Target{closest(){return link;}}
 Object.assign(globalThis,{window:win,document:doc,Element:Target,location:{href:'https://arenaturka.com/admin/medya/3056',origin:'https://arenaturka.com',pathname:'/admin/medya/3056',search:'',assign:(url:string)=>{visited=url;}}});
 doc.addEventListener(ADMIN_CONFIRM_EVENT,event=>{request=(event as CustomEvent).detail;request.claim();});
 const click=(extra={})=>{const event=Object.assign(new Event('click',{cancelable:true}),{button:0,metaKey:false,ctrlKey:false,shiftKey:false,altKey:false,...extra});Object.defineProperty(event,'target',{value:new Target()});doc.dispatchEvent(event);return event;};
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 try{
  initUnsavedNavigation({isDirty:()=>dirty,description:'Kayıt sürüyor.'});
  assert.equal(click({ctrlKey:true}).defaultPrevented,false);assert.equal(request,undefined);
  link.target='_blank';assert.equal(click().defaultPrevented,false);link.target='';
  dirty=false;assert.equal(click().defaultPrevented,false);dirty=true;
  assert.equal(click().defaultPrevented,true);assert.equal(request.description,'Kayıt sürüyor.');
  request.resolve(false);await tick();assert.equal(visited,'');
  assert.equal(click().defaultPrevented,true);request.resolve(true);await tick();assert.equal(visited,link.href);
  const approved=new Event('beforeunload',{cancelable:true});win.dispatchEvent(approved);assert.equal(approved.defaultPrevented,false);
  win.dispatchEvent(new Event('pageshow'));
  const restored=new Event('beforeunload',{cancelable:true});win.dispatchEvent(restored);assert.equal(restored.defaultPrevented,true);
 }finally{Object.assign(globalThis,previous);}
});
